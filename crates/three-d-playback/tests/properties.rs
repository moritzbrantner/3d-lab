//! Random frame times, checked with whole numbers that cannot round.

use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use three_d_playback::{
    PlaybackClock, PlaybackDirection, PlaybackMode, TransitionClock, TransitionCurve,
};

/// Frame times and durations are multiples of this part of a second, so the test can count ticks.
const TICKS: u64 = 960;

fn seeded(cases: u32) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(0x3DC10C),
        failure_persistence: None,
        ..ProptestConfig::default()
    }
}

fn seconds(ticks: u64) -> f64 {
    ticks as f64 / TICKS as f64
}

proptest! {
    #![proptest_config(seeded(1024))]

    #[test]
    fn uneven_frames_end_at_the_tick_that_was_counted(
        // Fifteen ticks are 1/64 of a second, which f32 stores exactly.
        duration in (1_u64..200).prop_map(|steps| steps * 15),
        frames in prop::collection::vec(0_u64..200, 0..200),
        speed in 0_u64..5,
        repeat in any::<bool>(),
        reverse in any::<bool>(),
    ) {
        let mode = if repeat { PlaybackMode::Loop } else { PlaybackMode::Clamp };
        let direction = if reverse { PlaybackDirection::Reverse } else { PlaybackDirection::Forward };
        let mut clock = PlaybackClock::new(seconds(duration) as f32, mode)
            .expect("positive duration")
            .with_direction(direction)
            .with_speed(speed as f64)
            .expect("valid speed");
        let mut total = 0;
        for frame in frames {
            let shown = clock.advance(seconds(frame)).expect("valid frame time");
            total += frame * speed;
            let at = if repeat { total % duration } else { total.min(duration) };
            let at = if reverse { duration - at } else { at };
            prop_assert!((f64::from(shown) - seconds(at)).abs() < 1e-5);
            let cycles = total / duration;
            prop_assert_eq!(clock.completed_cycles(), if repeat { cycles } else { cycles.min(1) });
            prop_assert_eq!(clock.is_finished(), !repeat && total >= duration);
        }
    }

    #[test]
    fn a_transition_rises_to_one_however_its_frames_fall(
        duration in (1_u64..200).prop_map(|steps| steps * 15),
        frames in prop::collection::vec(0_u64..200, 1..100),
        smooth in any::<bool>(),
    ) {
        let curve = if smooth { TransitionCurve::SmoothStep } else { TransitionCurve::Linear };
        let mut clock = TransitionClock::new(seconds(duration) as f32, curve).expect("positive");
        let mut total = 0;
        let mut last = 0.0;
        for frame in frames {
            clock.advance(seconds(frame)).expect("valid frame time");
            total += frame;
            let share = total.min(duration) as f64 / duration as f64;
            let expected = if smooth { share * share * (3.0 - 2.0 * share) } else { share };
            prop_assert!((f64::from(clock.weight()) - expected).abs() < 1e-5);
            prop_assert!(clock.weight() >= last);
            prop_assert_eq!(clock.is_complete(), total >= duration);
            last = clock.weight();
        }
    }
}
