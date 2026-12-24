# Driving physics, game logic, replay

`src/physics/` moves the car, `src/game/` makes a game of it. Both are plain TypeScript without DOM or graphics: they also run in Node, some 200 times faster than real time, and that is how they are tested.

## Use

```ts
const game = new Game(track, null, settings); game.input.attach(window, canvas);
// every frame
game.input.enabled = !ui.modal; game.update(seconds);          // real seconds since the last frame
draw(game.car, game.view, game.weather, seconds * game.flow);  // flow: 1, slow motion of the replay, 0 while it is held
sound(game.car, game.events); ui.update(game.hud, game.playRate);
```

`start()` (countdown from 5), `restart()` (from 3), `demo(s)` (the computer drives), `replay()`, `endReplay()`, `pause()`, `resume()`, `reset()`, `toMenu()`. `game.broken[i]` = 1: thing i of `track.solids` lies on the ground. `game.counts = false`: nothing is read from the browser or stored there (tests); `result.driver` says who drove, a run of the computer never becomes a best time.

## Files

| file | what |
|---|---|
| `physics/car.ts` | one rigid body, four wheels on springs, tyre forces, air, events; 480 steps per second |
| `physics/tyre.ts` | grip from one curve over the combined slip; tarmac, loose dirt, soft ground, water that lifts the tyre |
| `physics/powertrain.ts` | engine, turbo, clutch, six gears, three locking differentials, brakes: solved together as friction couplings |
| `physics/collide.ts` | bodywork against trunks, stones, posts, bushes and the ground |
| `physics/driver.ts`, `params.ts` | hands and feet of the driver, automatic gearbox; all numbers of the car |
| `physics/hands.ts` | the steering wheel as one sees it: slower and softer than the front wheels, the car never reads it |
| `physics/ai.ts` | the computer driver: speed plan for the line of the film, steering by slip angle, handbrake in the hairpin |
| `game/game.ts` | phases, clock, splits, penalties, resets, ghost, what the tape records |
| `game/stage.ts` | start, finish, weather along the road, pace notes read from the curvature of the road |
| `game/tape.ts`, `director.ts` | recording at 60 Hz; cuts, slow motion and left out pauses of the replay |
| `game/record.ts`, `check.ts`, `physics/num.ts` | a run as inputs of the driver, and driving it again; sine, exponent & co. from + − × ÷ √ only, so that every browser gives the same digits |
| `game/cameras.ts`, `helmet.ts` | cockpit with the head of the driver, outside cameras |

## Hands and feet

A key is not an angle of the wheels. The front wheels point by themselves where the front axle really goes (as castor does it in a car); the key adds the slip that gives the wanted share of the side force. So the car turns in as hard as the ground allows at any speed, and the tail is free to come round to about 25°.

**Into a slide:** foot off the throttle and a key, a stab of the brake and a key (a brake that stays down for longer than .3 s keeps the car straight), a flick to the other side first, or the handbrake (it opens the clutch, the rear wheels stop at once, the engine keeps its revs). **Out of it:** let the key go or press the other one. The rear tyres push the tail back by themselves, so hard that the car would swing over to the other side; the front axle holds against that (`HANDS.hold`, `back`), and the tail stands still when it is in line.

The **steering help** (0 … 1) catches a tail that comes round too far, calms the car and lets it follow the road a little while no key is pressed; it also takes away a part of the wheelspin. The brakes never lock for long, each axle has a foot of its own.

| help .5, key held 1 – 1.5 s | 60 | 80 | 100 km/h |
|---|---|---|---|
| key and full throttle | 26° | 24° | 21° |
| foot off, key | 13° | 19° | 20° |
| handbrake .4 s and key | 29° | 33° | 37° |

`node test/feel.slides.ts` prints the whole table, `node test/feel.ts` lets simulated beginners drive the stage. **Change numbers with these two and with a real keyboard, not with lap times:** the fastest car on paper is one on rails.

## A run as text

`game.hud.result.record` holds everything the person did, with the step of the physics (1/480 s) in which it happened: 1 – 3 kB with keys, 13 kB with a gamepad. `checkRun(track, record)` drives it again in .2 s and finds time, splits and penalties by itself, equal to the last digit on every computer and browser (tried between Node on ARM and Chrome on x86). So a list of best times has to believe nobody. Every record begins with a fingerprint of the car and the stage (`fingerprint(track)`): when anything there changes, older records answer `other physics` instead of a wrong time. After `checkRun`, `game.tape` has the car 60 times a second, for example for the ghost of somebody else.

## What the wheels and the events tell

`car.wheels[0…3]` = front left, front right, rear left, rear right. Always filled; a wheel in the air has `contact = false`, `load = 0` and no ground.

| field | meaning |
|---|---|
| `x y z`, `load` | contact patch in the world; force on the ground in N (about 3000 at rest, up to 34000) |
| `slipLong`, `slipLat` | speed of the rubber over the ground, m/s: along (+ = spins, − = locks), across (+ = to the right) |
| `water`, `dirt`, `soft` | standing water in metres, loose dirt 0…1, 0 = tarmac … 1 = moss and mud |

| event | when | strength 1 = |
|---|---|---|
| `splash` | a wheel dives into water deeper than 6 mm (`wheel`, `side`) | 26 mm at 100 km/h |
| `hit` | something was hit (`side`, `solid`, velocity before it `vx vy vz`); no `solid` = the ground | 9 m/s lost at once |
| `scrape` | bodywork rubs along something, every .09 s (`side`, `solid`) | 12 m/s |
| `bang` | a wheel reaches the rubber stop (`wheel`) | 3 m/s |
| `liftOff`, `land` | all wheels in the air for .06 s; back on the ground | 108 km/h; falling with 3.5 m/s |
| `backfire`, `shiftUp`, `shiftDown` | pops in the exhaust (lifting above 4600 rpm, changing up, limiter); the lever moves | full boost |

## Rules of the stage

* The car stands at s = 10, the clock stops at s = 1500, splits at 401, 802, 1203. Behind the finish the computer takes over and brakes; the car stands by s = 1714, before the wood gets dense.
* `hud.time` never contains penalties, `result.time` does. A reset costs 5 s. Leaving the road costs nothing, unless more than 8 m were won by it (5 s).
* The car is put back by itself: after 1.6 s on its roof; when it does not get 2.5 m away in 3.5 s although the player tries; when it rocks within 8 m for 6.5 s; after 15 s beside the road; more than 25 m away at once. It always returns 4 m before the place where it left the road.
* The best run is kept in `localStorage` (`trollvei84.best`, 40 kB) with place and attitude 15 times a second. `game.ghost` is its car now or null, `game.ghostShow` 0…1 says how clearly it may be seen (0 while it is as near as the own car). It is drawn by `src/render/ghost.ts`, see [outside.md](outside.md).

## Decisions worth knowing

* **Contacts take speed away, they never push.** A hit is an impulse that stops the movement into the trunk; what is left of an overlap is moved out by at most 2 cm per step. So nothing sticks and nothing explodes. The corners of the body are round (.42 m) and the push acts nearer to the middle.
* **A tree costs speed, not the game** (`TREE`). With the corner the sheet metal gives way and leads the car past; in the middle it is thrown back, the clutch opens and the nose swings to the side that is free, so full throttle is enough to go on. Low stones are shoved aside by a slow car, bushes let it through.
* **The body moves, the car does not hop.** Soft springs, 3.9° of roll at .8 g, 2.3° of dive; deep in the travel the dampers get harder and rubber gives back only a part. After the crest it goes down once, comes up once and is quiet. **Lifting turns the car in:** the engine brakes mostly the rear axle.
* **Ditches are left without help.** A car on its side rolls back on its wheels (`RIGHT`), slow wheels find grip in soft ground (`DIG`).
* **The rubber bends before it slides** (relaxation over .12 m along, .32 m across). That keeps a standing car still to .1 mm without a special case, and gives the steering its weight.
* **The film is the measure.** Mass, springs, dampers and gears are those of its simulation; the computer driver on its line has the same effective speed and accelerations (last table of the test). It drives below the limit and holds the tail by itself, so it still arrives when grip, springs or inertia are changed by a third; the film's long slide through the hairpin is only a short one with the handbrake here, holding it costs more than a second.
* **The replay is planned before it runs.** The director goes through the tape, looks from every camera at the car and takes another one when it would be run over or when trunks are in the way for more than a fifth of the time. Tripods move a few metres along the road when a snow pole or a sign stands close to the lens, so things may be planted without looking at the cameras.

## Tests

`node test/physics.test.ts [parts]` – more than 140 measurements with limits, about 15 s. Among them: ten minutes of random keys from random places, people made of code who play from the countdown to the time card, every picture of their replays, the ghost against its own run, records that are driven again. `test/drive.html` shows the car from above with all forces, for the keyboard.

| | |
|---|---|
| 0–60, 0–100 km/h; top speed; 100–0 | 2.1 s, 3.7 s; 142 km/h; 43 m on the wet road |
| steady circle R 30 / 50 / 100 m | .79 / .78 / .85 g |
| jump at 86 / 108 / 122 / 137 km/h | .04 / .40 / .52 / .60 s in the air, 1.7 / 4.0 / 6.3 / 6.1 g at the landing |
| tree of 32 cm at 100 km/h, beside the middle by 0 / .3 / .6 / .85 m | 9 / 39 / 83 / 100 km/h four seconds later |
| computer driver | 56.6 s, never more than .6 m from the line |
