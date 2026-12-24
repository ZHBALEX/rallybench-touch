# Handling

What the car should be: somebody who has never played reaches the finish on the first or second try, and somebody who knows rally games can throw the car into a slide on purpose, hold it there with the throttle and catch it. Keys first, a gamepad second. How the steering works is in [physics.md](physics.md); this page is about how it was tuned and what to watch when somebody changes it.

## People made of code

Nobody can judge a car by numbers alone, but a hundred beginners cannot be asked after every change. So `test/feel.people.ts` has people that see the road as far as a person sees it, react 180 to 360 ms late, press keys only on or off, judge bends wrong, brake too late, forget to lift, panic, steer against a slide too late or not at all, and press R when they are stuck. Three kinds: never played, plays sometimes, good. They drive the real game (`Game.update`), rules and rescue included.

| command | what it tells |
|---|---|
| `node test/feel.ts [n=100] [help=0,.5,1] [fps=30] [jitter=.5] [gearbox=manual]` | who arrives, time, resets, hits, metres beside the road, spins, the longest stand; `map=1`: where |
| `node test/feel.slides.ts [help=.5]` | five ways into a slide on an endless plane: angle, how long, does it swing over to the other side afterwards |
| `node test/feel.slides.ts bends=1` | a robot with keys that wants to go through six bends of the stage sideways |
| `node test/feel.steps.ts` | what a short tap and a held key do, at six speeds |
| `node test/feel.input.ts` | keyboard and gamepad, from the event to the front wheels |

All of them take `set=h.catch:.5,p.tarmac.mu:.9` to try other numbers of `HANDS` and `CAR` (`src/physics/params.ts`) without changing a file. Differences below 4 s between two tables of 100 people are chance: take more people, or other ones (`seed=1001`).

## Before and after

The same 100 people per line. "Before" is the first car: safe, but it ran as if on rails.

| help | people | middle time | in 110 s | resets | beside the road |
|---|---|---|---|---|---|
| 0 | never played | 125 → 128 s | 17 → 21 % | 1.7 → 1.5 | 556 → 453 m |
| 0 | sometimes | 101 → 98 s | 68 → 84 % | 1.4 → 1.0 | 407 → 360 m |
| 0 | good | 79 → 92 s | 100 → 94 % | 1.2 → 1.1 | 194 → 290 m |
| .5 (as set) | never played | 102 → 87 s | 67 → 85 % | 1.2 → .8 | 340 → 208 m |
| .5 | sometimes | 83 → 74 s | 95 → 100 % | .8 → .4 | 264 → 180 m |
| .5 | good | 61 → 69 s | 100 → 100 % | .2 → .5 | 102 → 150 m |
| 1 | never played | 96 → 80 s | 78 → 97 % | 1.1 → .4 | 291 → 150 m |
| 1 | sometimes | 77 → 69 s | 98 → 100 % | .7 → .5 | 206 → 136 m |
| 1 | good | 56 → 61 s | 100 → 100 % | .1 → .2 | 56 → 111 m |

Beginners got faster: they run wide less often and spend less time beside the road. Good ones lost time: the simulated ones do not use slides to get round a bend, they only have to deal with them. At 30, 60 and 144 pictures per second, with uneven ones and with the manual gearbox the times are the same within chance.

Slides on purpose at 80 km/h with help .5, largest angle:

| | before | after |
|---|---|---|
| key and full throttle | 6° | 24° |
| foot off the throttle and key | 5° | 19° |
| stab of the brake and key | 5° | 17° |
| flick to the other side first | 7° | 18° |
| handbrake for .4 s and key | 22° | 33° |
| bends of the stage, sideways and on the road | 22 of 30, 13° on average | 26 of 30, 25° |

After letting go the tail is back in .7 to .9 s and does not swing over to the other side.

## What made the difference

1. **A key asks for side force, not for a turning speed.** The first car held the turning speed that the road could carry, which is exactly what keeps a tail from coming out. Now the front wheels point where the front axle goes, the key adds the slip.
2. **The help catches late and gently.** It steers against the slide only from an angle on (`catchFrom`, more with a key into the slide: `dare`) and does the rest by calming the car once no key is pressed (`calmHelp`). Strong catching looked safe and was worse for everybody: it threw the car over to the other side.
3. **The front axle holds against the rear one while the tail comes back** (`hold`, `back`, `meet`), so it does not whip.
4. **A stab of the brake turns the car in, a brake that stays down keeps it straight** (`stab`, `sure`). Beginners keep brake and key down together: that used to turn the car by up to 60°, now it stays under 30°.
5. **The wheel in the picture is slower than the front wheels** (`src/physics/hands.ts`): the car answers in the first picture after the key, hands and arms follow as fast as hands can.

## Turning the numbers

| the car … | try |
|---|---|
| does not want to slide | `slip` up to 1.35; after a stab of the brake `lockTurn` up (1.5: 24° instead of 17°) |
| comes round too far with the handbrake | `catchFrom` and `dare` down |
| snaps back, or floats after the slide | `back`, seconds until the tail is in line: 1.2 turns it back at 18°/s, .8 at 25, .5 at 36 |
| turns round when the brake is held in a bend | `sure` up, `stab` down |
| weaves while no key is pressed | `calmHelp` up |
| jumps at short taps | `press`, `pressFast` up |

Watch `road`: with full help it must stay below 1, or the car goes on turning by itself after the key.

## What the player sees

* **Cockpit:** the head has weight. Braking throws it 3 cm forward and lets it nod, a bend leans it 1 to 3 cm to the outside, both well damped, on top of the roll and dive of the body. In a slide it looks up to 13° to where the car really goes, to the right only: to the left it looks already, and the helmet of the driver would hide the road.
* **From behind:** the camera looks along the way of the car, not along its nose: in a slide one sees the side of the car. It comes closer under braking and falls back when the car pulls away.
* **A hit** throws every camera that rides on the car or behind it: once forward and down, one or two damped swings, quiet after .4 s. It counts from 1.2 m/s of lost speed on and grows ever more slowly: up to 6 cm and 4° in the car, half a metre behind it; the cameras beside the road stay still. The car in the picture follows its dent: it goes on into the tree by the depth of the dent, stays while it touches and comes back in a third of a second. Both come from the damage (`Damage.jerks`, `Damage.lean()`); the physics knows nothing of them.
* **Shake and the movements of the head** follow the setting "camera shake"; the direction and the distance of the camera behind the car do not.

## Keyboard and gamepad

* Both sides pressed: the last key counts, so a flick does not wait for the first finger. A tap shorter than a picture counts for one.
* Cmd and Alt lie beside the space bar (handbrake). The keys for driving stay with the game while one of them is down: Cmd with an arrow would leave the page. Cmd + W cannot be kept from the browser. macOS does not tell when a key is let go under Cmd, so letting go of Cmd lets go of everything.
* The window loses the focus: nothing is held any more; a key that still repeats is held again when it comes back.
* Stick: 6 % dead zone and a soft start, triggers 3 %. Whoever does more wins, keys or pad.
