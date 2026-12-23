//! Random cameras, matrices and triangles, checked without the ray formula that picking uses.

use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use three_d_animation::{Mat4, Quat};
use three_d_camera::PerspectiveCamera;
use three_d_core::{Mesh, Vec3};
use three_d_projective::picking::{CullMode, PickRay};
use three_d_projective::{transform_point_projective_f64, untransform_point_projective_f64};

type P = [f64; 3];

const VIEWPORT: [u32; 2] = [800, 500];

fn seeded(cases: u32) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(0x3D91C),
        failure_persistence: None,
        ..ProptestConfig::default()
    }
}

fn vector(range: f32) -> impl Strategy<Value = Vec3> {
    [-range..range, -range..range, -range..range].prop_map(|[x, y, z]| Vec3::new(x, y, z))
}

fn camera() -> impl Strategy<Value = PerspectiveCamera> {
    (vector(1.0), 6.0_f32..15.0, vector(1.0), 0.5_f32..1.5).prop_filter_map(
        "looks somewhere",
        |(side, away, target, field_of_view)| {
            let eye = target + side.normalized()? * away;
            let up = Vec3::new(0.0, 1.0, 0.0);
            PerspectiveCamera::new(eye, target, up, field_of_view, 1.6, 0.5, 40.0).ok()
        },
    )
}

fn model() -> impl Strategy<Value = Mat4> {
    (
        vector(1.0),
        vector(3.0),
        [0.3_f32..2.0, 0.3_f32..2.0, 0.3_f32..2.0],
        any::<bool>(),
    )
        .prop_map(|(position, turn, [x, y, z], mirrored)| {
            let rotation = Quat::from_euler_xyz(turn.x, turn.y, turn.z);
            let x = if mirrored { -x } else { x };
            Mat4::trs(position, rotation, Vec3::new(x, y, z))
        })
}

/// Where a point lands on the screen, and its depth between 0 and 1.
fn on_screen(view: Mat4, point: P) -> P {
    let [x, y, depth] = transform_point_projective_f64(view, point).expect("in front");
    let [width, height] = VIEWPORT.map(f64::from);
    [(x + 1.0) / 2.0 * width, (1.0 - y) / 2.0 * height, depth]
}

/// Twice the signed area of a triangle on the screen, where y points down.
fn area(a: P, b: P, c: P) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

proptest! {
    #![proptest_config(seeded(2048))]

    #[test]
    fn a_projected_point_comes_back(camera in camera(), point in vector(3.0)) {
        let view = camera.view_projection_matrix();
        let point = [point.x, point.y, point.z].map(f64::from);
        let there = transform_point_projective_f64(view, point).expect("in front");
        let back = untransform_point_projective_f64(view, there).expect("invertible");
        for axis in 0..3 {
            prop_assert!((back[axis] - point[axis]).abs() < 1e-6);
        }
    }

    /// Draws the triangles like a renderer does, in screen space with a depth test, and compares
    /// the triangle under the pointer.
    #[test]
    fn picking_finds_the_triangle_a_renderer_would_draw(
        camera in camera(),
        model in model(),
        corners in prop::collection::vec(vector(2.0), 9..30),
        pixel in [150.0_f64..650.0, 100.0_f64..400.0],
        cull in prop_oneof![Just(CullMode::None), Just(CullMode::Back), Just(CullMode::Front)],
    ) {
        let count = corners.len() / 3 * 3;
        let mesh = Mesh::new(corners[..count].to_vec(), (0..count as u32).collect())
            .expect("every corner exists");
        let view = camera.view_projection_matrix();
        let screen: Vec<P> = mesh
            .vertices()
            .iter()
            .map(|corner| {
                let corner = [corner.x, corner.y, corner.z].map(f64::from);
                on_screen(view, transform_point_projective_f64(model, corner).expect("affine"))
            })
            .collect();
        let pointer = [pixel[0], pixel[1], 0.0];
        let mut drawn: Option<(usize, f64)> = None;
        for (index, corners) in screen.chunks(3).enumerate() {
            let [a, b, c] = [corners[0], corners[1], corners[2]];
            let whole = area(a, b, c);
            let parts = [area(b, c, pointer), area(c, a, pointer), area(a, b, pointer)]
                .map(|part| part / whole);
            // Too close to an edge to call, or seen from the side.
            prop_assume!(whole.abs() > 1.0 && parts.iter().all(|part| part.abs() > 1e-6));
            // Counterclockwise fronts turn clockwise when y points down.
            let front = whole < 0.0;
            let hidden = match cull {
                CullMode::None => false,
                CullMode::Back => !front,
                CullMode::Front => front,
            };
            if hidden || parts.iter().any(|&part| part < 0.0) {
                continue;
            }
            // Depth after the divide is linear on the screen.
            let depth = parts[0] * a[2] + parts[1] * b[2] + parts[2] * c[2];
            if (0.0..=1.0).contains(&depth) && drawn.is_none_or(|(_, nearest)| depth < nearest) {
                drawn = Some((index, depth));
            }
        }

        let ray = PickRay::from_viewport(view, VIEWPORT, pixel).expect("inside the viewport");
        let (start, direction) = (ray.origin(), ray.direction());
        let end = std::array::from_fn(|axis| start[axis] + direction[axis] * ray.max_distance());
        prop_assert!(on_screen(view, start)[2].abs() < 1e-6);
        prop_assert!((on_screen(view, end)[2] - 1.0).abs() < 1e-6);

        let hit = ray
            .intersect_mesh(&mesh, model, cull)
            .expect("affine model");
        prop_assert_eq!(hit.map(|hit| hit.triangle_index), drawn.map(|(index, _)| index));
        if let (Some(hit), Some((_, depth))) = (hit, drawn) {
            let landed = on_screen(view, hit.position);
            prop_assert!((landed[0] - pixel[0]).abs() < 1e-3);
            prop_assert!((landed[1] - pixel[1]).abs() < 1e-3);
            prop_assert!((landed[2] - depth).abs() < 1e-6);
        }
    }
}
