# Bonkberg — design brief

**Player promise:** you are a round little penguin on a melting ice floe with your friends, and every six seconds you all fling yourselves at once — and the sea gets whoever guessed wrong.

**Target feeling:** giggling panic. Short commit → shared reveal → slapstick chaos → instant next decision.

**Primary verb:** slingshot (drag back, release). **Secondary:** grab fish (weight), as a seal: flick snowball (drag) or tip the ice edge (tap).

**Every ~6 s:** plan (4 s, hidden) → reveal arrows (0.8 s) → resolve physics (≤2.4 s) → crack (0.6 s) → plan.
**Across 1–2 min:** floe loses a telegraphed chunk every round; players drop out and become seals who can claw back on.
**Lose / learn / restart:** you splash → you are a seal next round with a new verb; the series is best of 5 matches with instant rematch.
**Rewarded:** reading opponents (charge where they will be, dodge where they won't), using fish weight, staying off the telegraphed crack.
**Risk:** big charges overshoot into the sea; standing still on the crack line drops you.
**Better player:** predicts others' reads, uses power control (short taps to reposition), baits charges near the edge.
**Next decision communicated by:** crack line drawn across the floe during planning, big timer ring around your penguin, fish on ice.
**Non-goals (this slice):** accounts, matchmaking, cosmetics shop, public deployment.

## Core loop contract
Player **drags a slingshot** to **stay on the ice and knock others off** while **a shrinking floe and simultaneous hidden aims** create risk; success gives **match wins / KO points and survival**, failure **turns you into a seal who can earn your way back** — never a spectator.

## Encounter plan
- Format: one circular-ish floe (~R 5.2 m) in open sea, portrait camera tilted ~55°, whole floe always visible.
- Start: penguins evenly on a ring at 55% radius facing in; first crack telegraphed from round 1.
- Escalation: each round one chunk (≈13–20% of area) breaks along the shown line; from round 8 two chunks; from round 11 the floe shrinks hard.
- Recovery beats: fish appear (≤2), seals rejoin on a KO.
- Telegraphs: crack line + shaded doomed side during planning; arrows revealed together before launch.

## Rules summary
- Aim power p ∈ [0,1], launch speed = 7.2·p / mass. Mass 1, 1.6 with fish (next round only).
- Ice: constant deceleration 3.6 m/s², collisions restitution 1.05 (slightly bouncy, toy-like).
- Leave the polygon → splash. KO credit goes to the player who started the contact chain.
- Seal: drag = snowball (fast, light), tap the ice = tip the edge near that spot (pulls nearby penguins toward the water). A seal with a KO climbs back on.
- Match ends at ≤1 penguin on ice (if 0, last to fall wins). Series: first to 3 match wins (best of 5), tie-break by KOs.
