//! Random camera paths and meshes against the plain meaning of a pixel budget.

use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use three_d_core::{Mesh, Vec3};
use three_d_lod::{
    LodView, ScreenSpaceLodPolicy, SelectionReason, SimplificationSettings, simplify_mesh,
};

fn seeded(cases: u32) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(0x3D10D),
        failure_persistence: None,
        ..ProptestConfig::default()
    }
}

/// Errors of up to eight levels, finest first. Neighbours may be equal.
fn errors() -> impl Strategy<Value = Vec<f32>> {
    prop::collection::vec(prop_oneof![Just(0.0_f32), 0.0_f32..0.05], 0..7).prop_map(|steps| {
        let mut total = 0.0;
        let mut errors = vec![0.0];
        for step in steps {
            total += step;
            errors.push(total);
        }
        errors
    })
}

/// A bumpy square with a border.
fn terrain() -> impl Strategy<Value = Mesh> {
    (3_usize..12).prop_flat_map(|side| {
        let heights = prop::collection::vec(-0.3_f32..0.3, (side + 1) * (side + 1));
        heights.prop_map(move |heights| {
            let mut mesh_vertices = Vec::new();
            for (index, height) in heights.into_iter().enumerate() {
                let (x, z) = (index % (side + 1), index / (side + 1));
                mesh_vertices.push(Vec3::new(x as f32, height, z as f32));
            }
            let mut indices = Vec::new();
            for z in 0..side {
                for x in 0..side {
                    let a = (z * (side + 1) + x) as u32;
                    let below = a + side as u32 + 1;
                    indices.extend([a, below, a + 1, a + 1, below, below + 1]);
                }
            }
            Mesh::new(mesh_vertices, indices).expect("a grid is a mesh")
        })
    })
}

/// Edges with a triangle on one side only, in a fixed order.
fn border(mesh: &Mesh) -> Vec<(u32, u32)> {
    let edges: Vec<_> = mesh
        .indices()
        .chunks(3)
        .flat_map(|t| [(t[0], t[1]), (t[1], t[2]), (t[2], t[0])])
        .collect();
    let mut open: Vec<_> = edges
        .iter()
        .copied()
        .filter(|&(a, b)| !edges.contains(&(b, a)))
        .collect();
    open.sort_unstable();
    open
}

proptest! {
    #![proptest_config(seeded(1024))]

    #[test]
    fn a_camera_path_gets_the_coarsest_level_it_may_see(
        errors in errors(),
        budget in 0.5_f32..8.0,
        margin in prop_oneof![Just(0.0_f32), 0.0_f32..0.6],
        distances in prop::collection::vec(1.0_f32..60.0, 1..60),
        height in 200.0_f32..1200.0,
        field_of_view in 0.5_f32..1.8,
    ) {
        let policy = ScreenSpaceLodPolicy::new(budget, margin);
        let mut shown = 0;
        for distance in distances {
            let view = LodView::new(distance, height, field_of_view);
            let next = policy.select_level(&errors, shown, view).expect("valid view");

            // How large an error looks: the share of the visible height at that distance.
            let visible = 2.0 * f64::from(distance) * (f64::from(field_of_view) / 2.0).tan();
            let pixels = |level: usize| f64::from(errors[level]) / visible * f64::from(height);
            // Skip levels that lie on a limit, where f32 and f64 may round apart.
            let limits = [1.0 - margin, 1.0, 1.0 + margin].map(|f| f64::from(budget) * f64::from(f));
            prop_assume!((0..errors.len()).all(|level| {
                limits.iter().all(|limit| (pixels(level) - limit).abs() > 1e-4 * limit)
            }));

            let mut ideal = 0;
            while ideal + 1 < errors.len() && pixels(ideal + 1) < limits[1] {
                ideal += 1;
            }
            prop_assert_eq!(next.ideal_level, ideal);
            // The promise to the viewer: nothing looks worse than the budget and its margin.
            prop_assert!(pixels(next.level) < limits[2]);
            match next.reason {
                SelectionReason::Kept => {
                    prop_assert_eq!(next.level, shown);
                    // Nothing coarser fits even with the margin to spare.
                    prop_assert!((shown + 1..errors.len()).all(|level| pixels(level) > limits[0]));
                }
                SelectionReason::Coarsened => {
                    prop_assert!(next.level > shown);
                    prop_assert!(pixels(next.level) < limits[0]);
                }
                SelectionReason::Refined => {
                    prop_assert!(next.level < shown);
                    prop_assert!(pixels(shown) > limits[2]);
                    prop_assert_eq!(next.level, ideal);
                }
            }
            shown = next.level;
        }
    }

    #[test]
    fn a_camera_that_shakes_inside_the_margin_never_switches_back(
        errors in errors(),
        budget in 0.5_f32..8.0,
        margin in 0.05_f32..0.6,
        distance in 1.0_f32..60.0,
        shakes in prop::collection::vec(-1.0_f32..1.0, 1..30),
    ) {
        let policy = ScreenSpaceLodPolicy::new(budget, margin);
        let mut shown = 0;
        let mut switches = 0;
        for shake in std::iter::once(0.0).chain(shakes) {
            // The margin is two sided, so half of it in either direction stays inside.
            let view = LodView::new(distance * (1.0 + shake * margin / 3.0), 720.0, 1.0);
            let next = policy.select_level(&errors, shown, view).expect("valid view").level;
            if next < shown {
                switches += 1;
            }
            shown = next;
        }
        prop_assert_eq!(switches, 0);
    }
}

proptest! {
    #![proptest_config(seeded(128))]

    #[test]
    fn a_simplified_mesh_is_smaller_within_its_error_and_keeps_a_locked_border(
        mesh in terrain(),
        share in 0.1_f32..0.9,
        allowed in 0.0_f32..0.5,
        lock in any::<bool>(),
    ) {
        let target = ((mesh.triangle_count() as f32 * share) as usize).max(1);
        let settings = SimplificationSettings::new(target, allowed).with_locked_border(lock);
        let result = simplify_mesh(&mesh, settings).expect("valid settings");

        prop_assert_eq!(result.result_triangle_count, result.mesh.indices().len() / 3);
        prop_assert!(result.result_triangle_count <= mesh.triangle_count());
        prop_assert!(result.relative_error <= allowed);
        // Every level shares the vertices of the source.
        prop_assert_eq!(result.mesh.vertices(), mesh.vertices());
        for triangle in result.mesh.indices().chunks(3) {
            prop_assert!(triangle[0] != triangle[1] && triangle[1] != triangle[2]);
            prop_assert!(triangle[2] != triangle[0]);
        }
        if lock {
            prop_assert_eq!(border(&result.mesh), border(&mesh));
        }
    }
}
