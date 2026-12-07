# Horde Breaker 3D

A 3D squad-shooter built with **Three.js**: hold the bridge over the sea against an endless horde.

## How to play
- **Drag** (touch), **move the mouse**, or use **← / →** (A / D) to steer your squad. Shooting is automatic.
- Shoot the blue **+1** tiles on the left to recruit soldiers. Break the striped **vault** on the right to reach gold **+N** tiles and purple **x2 SQUAD** tiles.
- **Ports** drift down the horde lane in pairs: break the blue **+N** port to teleport soldiers straight into your back rows, and keep your fire off the red **−N** port. Breaking it costs you soldiers, while dodging it pays a small bonus.
- Fire through the moving **x2 gate** to double every bullet that passes through it.
- Smash **POWER crates** rolling down the lane: each one powers your gun up a star; a 4th crate **evolves** it to the next tier (max one tier above your unlocked arsenal, then OVERCHARGE).
- **Punch traps** on the sides wipe out rows of zombies. Brutes and bosses (every 5th level) show their HP.
- Kills charge the **AIRSTRIKE** (button or Space).
- Your soldiers are your lives: when the horde reaches the squad, soldiers fall. Lose them all and you're overrun.
- Earn coins every run (even when you lose) and spend them on permanent **Upgrades**.
- Kill streaks (NICE → GREAT → RAMPAGE → … → IMMORTAL) pay bonus coins, and your combo multiplies coin drops up to x1.5.
- After a win, stop the needle on the bonus bar to multiply your coins (x2 / x3 / x5). Come back daily for a growing **Daily Gift**.

## Weapon tiers
Beating levels permanently unlocks a stronger starting weapon, and your squad's armor color changes with it:

| Tier | Weapon | Unlocks after | Style |
|---|---|---|---|
| 1 | Pistol | start | single shots |
| 2 | Rifle | L1 | faster, harder |
| 3 | SMG | L2 | bullet spray |
| 4 | Shotgun | L4 | pellet cone |
| 5 | Minigun | L6 | bullet hose |
| 6 | Laser | L8 | piercing beams |
| 7 | Plasma | L10 | piercing splash orbs |
| 8 | Rockets | L12 | big explosions |
| 9 | Tesla | L15 | chain lightning |
| 10 | Railgun | L18 | pierces the whole lane |

## Enemies
| Enemy | First seen | Notes |
|---|---|---|
| Walker | L1 | the basic horde |
| Runner | L2 | fast and fragile |
| Brute | L3 | giant tank with an HP label |
| Shielder | L4 | riot shield soaks bullets until broken (rockets/railgun ignore it) |
| Spitter | L6 | stops at range and lobs acid at your squad |
| Bloater | L8 | explodes: on your squad if it reaches you, on the horde if you pop it |
| Armored | L10 | small arms do 40%; heavy weapons hit full |
| Bosses | every 5th level | **Warlord** (summons minions), **Abomination** (births bloaters and spitters), **Titan** (ground-slams your squad) |

Five worlds (Harbor Run, Sunset Pier, Midnight Bridge, Toxic Bay, Lava Gulf) cycle every five levels, with endless rising difficulty.
Recruits teleport straight into formation; the front ranks fire with aim assist. Visuals: PBR lighting with sky reflections, animated waves, contact shadows, blood decals, ragdoll knockbacks (punch traps knock zombies into the sea), muzzle flashes and a colour-graded bloom pass.
Progress is saved in `localStorage`. Graphics auto-drop to LOW on slow devices (toggle in the pause menu).

## 3D models (Blender)
Soldiers, every zombie type, the brute, the three giant villains (Warlord, Abomination, Titan), the burning car wrecks and the
suspension towers are modelled procedurally in Blender by `assets/src/build_models.py` and exported to `assets/models/*.glb`
(source scene: `assets/src/models.blend`). Rebuild them with:

```bash
blender -b -P assets/src/build_models.py -- all
```

Mesh names encode the animation part and tint mask (`p<part>m<mask>_*`); the game merges each GLB into one instanced
geometry driven by a vertex-shader walk cycle, so hundreds of zombies stay cheap. If a model fails to load, the procedural
fallback characters are used.

Villains are colossal (bosses stand ~18 m tall): the ground shakes with every step, an aura light follows them, a boss
health bar appears, the camera pulls back to frame them, and they crash onto the bridge when they fall.

## Run locally
ES modules need an HTTP server:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Three.js r170 is vendored in `vendor/three` (MIT), so the game runs offline.
Append `?bot&speed=4` to the URL to watch an auto-playing bot.
