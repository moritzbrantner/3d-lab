//! Random clips, limbs and hierarchies, checked against slower code that works differently.

use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use three_d_animation::ik::{
    IkGoal, IkLayer, IkRig, IkStatus, IkWorkspace, LimbGoal, TwoBoneChain,
};
use three_d_animation::sampling::{CompiledClip, QuantizationBudget, QuantizedClip};
use three_d_animation::{
    AnimationClip, AnimationTrack, Interpolation, Keyframe, KeyframeTrack, LoopMode, Quat,
    Transform, TransformNode, world_matrices,
};
use three_d_core::Vec3;

const NODES: usize = 4;

type P = [f64; 3];
type Q = [f64; 4];

fn seeded(cases: u32) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(0x3D1AB),
        failure_persistence: None,
        ..ProptestConfig::default()
    }
}

fn vector(range: f32) -> impl Strategy<Value = Vec3> {
    [-range..range, -range..range, -range..range].prop_map(|[x, y, z]| Vec3::new(x, y, z))
}

/// Any rotation or a small one, not always of unit length.
fn rotation() -> impl Strategy<Value = Quat> {
    let any = [-1.0_f32..1.0, -1.0_f32..1.0, -1.0_f32..1.0, -1.0_f32..1.0]
        .prop_filter("long enough", |q| {
            q.iter().map(|c| c * c).sum::<f32>() > 0.05
        });
    let small = [-0.2_f32..0.2, -0.2_f32..0.2, -0.2_f32..0.2, 0.9_f32..1.1];
    prop_oneof![any, small].prop_map(|[x, y, z, w]| Quat::new(x, y, z, w))
}

fn mode() -> impl Strategy<Value = Interpolation> {
    prop_oneof![
        Just(Interpolation::Step),
        Just(Interpolation::Linear),
        Just(Interpolation::SmoothStep)
    ]
}

fn track<T: Copy + std::fmt::Debug>(
    value: impl Strategy<Value = T>,
    mode: impl Strategy<Value = Interpolation>,
) -> impl Strategy<Value = KeyframeTrack<T>> {
    (
        prop::collection::vec((0.01_f32..0.7, value), 1..12),
        0.0_f32..0.5,
        mode,
    )
        .prop_map(|(keys, start, mode)| {
            let mut time = start;
            let frames = keys
                .into_iter()
                .map(|(gap, value)| {
                    let frame = Keyframe { time, value };
                    time += gap;
                    frame
                })
                .collect();
            KeyframeTrack::new(frames, mode).expect("times grow")
        })
}

fn clip() -> impl Strategy<Value = AnimationClip> {
    let one = prop_oneof![
        (0..NODES, track(vector(5.0), mode()))
            .prop_map(|(node, track)| AnimationTrack::Translation { node, track }),
        (0..NODES, track(rotation(), mode()))
            .prop_map(|(node, track)| AnimationTrack::Rotation { node, track }),
        (0..NODES, track(vector(3.0), mode()))
            .prop_map(|(node, track)| AnimationTrack::Scale { node, track }),
    ];
    (prop::collection::vec(one, 1..7), any::<bool>()).prop_map(|(tracks, repeat)| {
        let mode = if repeat {
            LoopMode::Repeat
        } else {
            LoopMode::Clamp
        };
        AnimationClip::new("random", tracks)
            .expect("has tracks")
            .with_loop_mode(mode)
    })
}

fn bits(pose: &[Transform]) -> Vec<u32> {
    pose.iter()
        .flat_map(
            |Transform {
                 translation: t,
                 rotation: r,
                 scale: s,
             }| { [t.x, t.y, t.z, r.x, r.y, r.z, r.w, s.x, s.y, s.z] },
        )
        .map(f32::to_bits)
        .collect()
}

fn wide(v: Vec3) -> P {
    [v.x, v.y, v.z].map(f64::from)
}

fn distance(a: P, b: P) -> f64 {
    (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>().sqrt()
}

fn unit(q: Quat) -> Q {
    let q = [q.x, q.y, q.z, q.w].map(f64::from);
    let length = q.iter().map(|c| c * c).sum::<f64>().sqrt();
    q.map(|c| c / length)
}

/// Rotates by the matrix-free formula p + 2w(v x p) + 2v x (v x p).
fn turn(q: Q, p: P) -> P {
    let cross = |a: P, b: P| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let v = [q[0], q[1], q[2]];
    let once = cross(v, p);
    let twice = cross(v, once);
    std::array::from_fn(|i| p[i] + 2.0 * q[3] * once[i] + 2.0 * twice[i])
}

fn conjugate(q: Q) -> Q {
    [-q[0], -q[1], -q[2], q[3]]
}

fn product(a: Q, b: Q) -> Q {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

fn angle(a: Q, b: Q) -> f64 {
    let between = product(conjugate(a), b);
    let sine = between[..3].iter().map(|c| c * c).sum::<f64>().sqrt();
    2.0 * sine.atan2(between[3].abs())
}

/// Turns from `a` a share of the way to `b` around one fixed axis, which is what SLERP means.
fn part_way(a: Q, b: Q, share: f64) -> Q {
    let mut between = product(conjugate(a), b);
    if between[3] < 0.0 {
        between = between.map(|c| -c);
    }
    let sine = between[..3].iter().map(|c| c * c).sum::<f64>().sqrt();
    if sine < 1e-12 {
        return a;
    }
    let half = sine.atan2(between[3]) * share;
    let axis = [0, 1, 2].map(|i| between[i] / sine * half.sin());
    product(a, [axis[0], axis[1], axis[2], half.cos()])
}

/// The two values around a time, counted from the front, and how far the time is between them.
fn around<T: Copy>(track: &KeyframeTrack<T>, mode: Interpolation, time: f64) -> (T, T, f64) {
    let frames = track.frames();
    let before = frames
        .iter()
        .filter(|key| f64::from(key.time) < time)
        .count();
    if before == 0 {
        return (frames[0].value, frames[0].value, 0.0);
    }
    if before == frames.len() {
        return (frames[before - 1].value, frames[before - 1].value, 0.0);
    }
    let (start, end) = (frames[before - 1], frames[before]);
    let share = (time - f64::from(start.time)) / (f64::from(end.time) - f64::from(start.time));
    let share = match mode {
        Interpolation::Step => share.floor(),
        Interpolation::Linear => share,
        Interpolation::SmoothStep => share * share * (3.0 - 2.0 * share),
    };
    (start.value, end.value, share)
}

/// A pose no track writes completely, so a sampler that skips or adds a node is seen.
fn base() -> Vec<Transform> {
    (0..NODES)
        .map(|node| Transform {
            translation: Vec3::new(node as f32, 0.5, -1.0),
            rotation: Quat::from_euler_xyz(0.1 * node as f32, 0.0, 0.0),
            scale: Vec3::new(1.0, 2.0, 3.0),
        })
        .collect()
}

proptest! {
    #![proptest_config(seeded(512))]

    #[test]
    fn positions_between_keys_follow_the_line(
        (mode, track) in mode().prop_flat_map(|mode| (Just(mode), track(vector(5.0), Just(mode)))),
        time in -0.5_f32..9.0,
    ) {
        let (from, to, share) = around(&track, mode, f64::from(time));
        let (from, to) = (wide(from), wide(to));
        let expected = std::array::from_fn(|i| from[i] + (to[i] - from[i]) * share);
        prop_assert!(distance(wide(track.sample(time)), expected) < 1e-3);
    }

    #[test]
    fn rotations_between_keys_turn_around_one_axis(
        (mode, track) in mode().prop_flat_map(|mode| (Just(mode), track(rotation(), Just(mode)))),
        time in -0.5_f32..9.0,
    ) {
        let (from, to, share) = around(&track, mode, f64::from(time));
        let (from, to) = (unit(from), unit(to));
        // Half a turn apart, both ways round are equally short.
        prop_assume!((0..4).map(|i| from[i] * to[i]).sum::<f64>().abs() > 1e-4);
        let sampled = unit(track.sample(time));
        prop_assert!(angle(sampled, part_way(from, to, share)) < 5e-5);
    }

    #[test]
    fn a_compiled_clip_and_a_cursor_change_no_bit(
        clip in clip(),
        times in prop::collection::vec(-3.0_f32..12.0, 1..40),
    ) {
        let compiled = CompiledClip::compile(&clip, NODES).expect("nodes exist");
        let mut cursor = compiled.cursor();
        for time in times {
            let (mut plain, mut stateless, mut followed) = (base(), base(), base());
            clip.sample(time, &mut plain).expect("finite time");
            compiled.sample(time, &mut stateless).expect("finite time");
            compiled.sample_with_cursor(time, &mut cursor, &mut followed).expect("finite time");
            prop_assert_eq!(bits(&plain), bits(&stateless));
            prop_assert_eq!(bits(&plain), bits(&followed));
        }
    }

    #[test]
    fn a_compressed_clip_stays_within_its_reported_error(
        clip in clip(),
        times in prop::collection::vec(0.0_f32..9.0, 1..40),
    ) {
        let budget = QuantizationBudget::new(1e-3, 1e-3, 1e-3);
        let Ok(compressed) = QuantizedClip::compress(&clip, NODES, budget) else {
            // Keys half a turn apart have no safe short way and are refused.
            return Err(TestCaseError::reject("refused"));
        };
        let error = compressed.measured_error();
        prop_assert!(error.translation <= budget.translation);
        prop_assert!(error.rotation_radians <= budget.rotation_radians);
        prop_assert!(error.scale <= budget.scale);
        for time in times {
            let (mut plain, mut packed) = (base(), base());
            clip.sample(time, &mut plain).expect("finite time");
            compressed.sample(time, &mut packed).expect("finite time");
            for (plain, packed) in plain.iter().zip(&packed) {
                // The samplers calculate in f32, which adds a little on top of the storage error.
                let moved = distance(wide(plain.translation), wide(packed.translation));
                prop_assert!(moved <= f64::from(error.translation) + 2e-6);
                let scaled = distance(wide(plain.scale), wide(packed.scale));
                prop_assert!(scaled <= f64::from(error.scale) + 2e-6);
                let turned = angle(unit(plain.rotation), unit(packed.rotation));
                prop_assert!(turned <= f64::from(error.rotation_radians) + 2e-6);
            }
        }
    }

    #[test]
    fn a_chain_of_nodes_carries_a_point_like_step_by_step_rotation(
        nodes in prop::collection::vec((vector(2.0), rotation(), 0.5_f32..1.5), 1..6),
        point in vector(2.0),
    ) {
        let hierarchy: Vec<_> = nodes
            .iter()
            .enumerate()
            .map(|(index, &(translation, rotation, scale))| TransformNode {
                parent: index.checked_sub(1),
                local: Transform { translation, rotation, scale: Vec3::new(scale, scale, scale) },
            })
            .collect();
        let world = world_matrices(&hierarchy).expect("parents come first");
        let mut expected = wide(point);
        for &(translation, rotation, scale) in nodes.iter().rev() {
            let turned = turn(unit(rotation), expected.map(|c| c * f64::from(scale)));
            expected = std::array::from_fn(|i| turned[i] + wide(translation)[i]);
        }
        let carried = world.last().expect("has a node").transform_point(point);
        prop_assert!(distance(wide(carried), expected) < 1e-3);
    }

    #[test]
    fn a_limb_reaches_what_it_can_and_keeps_its_bones(
        hip in vector(2.0),
        upper in vector(1.0),
        lower in vector(1.0),
        turned in [rotation(), rotation(), rotation()],
        target in vector(3.0),
        pole in prop::option::of(vector(3.0)),
    ) {
        prop_assume!(upper.length() > 0.1 && lower.length() > 0.1);
        let rig = IkRig::new(vec![None, Some(0), Some(1)]).expect("a chain");
        let chain = TwoBoneChain::new(&rig, 0, 1, 2).expect("a chain");
        let pose: Vec<_> = [hip, upper, lower]
            .into_iter()
            .zip(turned)
            .map(|(translation, rotation)| Transform { translation, rotation, ..Transform::IDENTITY })
            .collect();
        let mut goal = LimbGoal::new(chain, target);
        goal.pole = pole;
        let mut workspace = IkWorkspace::new(3);
        let mut solved = pose.clone();
        workspace
            .solve(&rig, &pose, &[IkLayer::new(IkGoal::Limb(goal), 1.0)], &mut solved)
            .expect("bones have a length");

        // The joints as the solved pose alone places them, not as the solver reports them.
        let first = unit(solved[0].rotation);
        let knee = turn(first, wide(solved[1].translation));
        let shin = turn(product(first, unit(solved[1].rotation)), wide(solved[2].translation));
        let foot: P = std::array::from_fn(|i| wide(hip)[i] + knee[i] + shin[i]);
        for (before, after) in pose.iter().zip(&solved) {
            prop_assert_eq!(before.translation, after.translation);
        }

        let (a, b) = (f64::from(upper.length()), f64::from(lower.length()));
        let away = distance(wide(hip), wide(target));
        // How close a circle with radius b around the end of the first bone gets to the target.
        let nearest = (away - (a + b)).max((a - b).abs() - away).max(0.0);
        prop_assert!((distance(foot, wide(target)) - nearest).abs() < 5e-3);
        if let Some(pole) = pole {
            // Seen along the line from the hip to the target, the knee points to the pole.
            let line: P = std::array::from_fn(|i| (wide(target)[i] - wide(hip)[i]) / away);
            let sideways = |p: P| -> P {
                let along: f64 = (0..3).map(|i| p[i] * line[i]).sum();
                std::array::from_fn(|i| p[i] - line[i] * along)
            };
            let knee = sideways(knee);
            let pole = sideways(std::array::from_fn(|i| wide(pole)[i] - wide(hip)[i]));
            let lengths = distance(knee, [0.0; 3]) * distance(pole, [0.0; 3]);
            let dot: f64 = (0..3).map(|i| knee[i] * pole[i]).sum();
            // A stretched leg or a pole on the line has no side.
            if lengths > 0.05 {
                prop_assert!(dot / lengths > 0.99);
            }
        }
        let status = workspace.outcomes()[0].status;
        if nearest > 1e-3 {
            prop_assert_eq!(status, IkStatus::Clamped);
        } else if nearest == 0.0 {
            prop_assert_eq!(status, IkStatus::Reached);
        }
    }
}
