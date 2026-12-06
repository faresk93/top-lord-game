# Horde Breaker 3D

A 3D squad-shooter built with **Three.js**: hold the bridge over the sea against an endless horde.

## How to play
- **Drag** (touch), **move the mouse**, or use **← / →** (A / D) to steer your squad. Shooting is automatic.
- Shoot the blue **+1** tiles on the left to recruit soldiers. Break the striped **vault** on the right to reach gold **+N** tiles and purple **x2 SQUAD** tiles.
- Fire through the moving **x2 gate** to double every bullet that passes through it.
- Smash **weapon crates** rolling down the lane: SMG, Shotgun, Laser, Rockets (up to Lv3).
- **Punch traps** on the sides wipe out rows of zombies. Brutes and **Warlord bosses** (every 5th level) show their HP.
- Kills charge the **AIRSTRIKE** (button or Space).
- Your soldiers are your lives: when the horde reaches the squad, soldiers fall. Lose them all and you're overrun.
- Earn coins every run (even when you lose) and spend them on permanent **Upgrades**.

Five worlds (Harbor Run, Sunset Pier, Midnight Bridge, Toxic Bay, Lava Gulf) cycle every five levels, with endless rising difficulty.
Progress is saved in `localStorage`. Graphics auto-drop to LOW on slow devices (toggle in the pause menu).

## Run locally
ES modules need an HTTP server:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Three.js r170 is vendored in `vendor/three` (MIT), so the game runs offline.
Append `?bot&speed=4` to the URL to watch an auto-playing bot.
