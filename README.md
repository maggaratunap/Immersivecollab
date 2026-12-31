# Immersive Collab

A shared 3D space in the browser. People open a link, pick a name and an avatar, and walk around the same room together. This is the bare starting point: avatars, the level, and multi-user rooms.

The name is a placeholder. See **Changing the name** below.

## What it does

- **Rooms**: the start screen lists rooms and how many people are in each. Anyone can create a room, listed or unlisted, and share its link (`https://your-site/?room=team-meeting`). The person who created a room can delete it. Up to 16 people per room.
- **Avatars**: rigged figures that stand, walk, run, jump and fly to match how each person moves, and look where they look. Shirt, skin tone, hair, headwear, eyewear, beard, trousers and hi-vis vest can be changed at any time.
- **Level**: a glass-walled team room (6.2 x 5.6 m) with a high table, stools and a display, beside a small lobby and hallway, with a plaza outside the windows. Walls and large furniture are solid when you walk; the door stands open. Fly mode goes through them, so you can look at the room from above.
- **Graphics**: *Detailed* has shadows and reflections in the polished floor. *Fast* turns them off. Headsets start in Fast. Change it by tapping the room name.

| Device | Controls |
|---|---|
| Computer | Drag to look, WASD to walk, Shift to sprint, Space to jump, Q / E to turn, F to fly, click the floor to walk there |
| Phone / tablet | Left stick to move, right stick or turning the phone to look, Run and Jump buttons |
| Meta Quest and other headsets | Press **VR**. Left stick walks (click to sprint), right stick turns (click to jump), B to fly, point at the floor and pull the trigger to walk there |
| Cardboard-style phone VR | Press **VR**, aim the ring at the floor and press the button to walk there |

Left out on purpose for now: voice, camera, file sharing (models and PDFs), and notes.

## Run it on your computer

Needs Node.js 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. Use two browser windows to see two people. VR and the phone gyroscope need HTTPS on anything other than `localhost`.

## Put it online (Render)

On https://render.com choose **New > Blueprint** and pick this repository. `render.yaml` sets up a free web service. On the free plan it sleeps when nobody visits, and the list of rooms is cleared when it restarts. An old room link still works: it makes the room again.

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATA_DIR` | `./data` | Where the list of rooms is saved |
| `MAX_ROOMS` | `200` | Number of rooms |
| `MAX_USERS_PER_ROOM` | `16` | People in one room at once |

## Changing the name

1. `app.config.json`: the name and tagline people see.
2. `package.json` and `render.yaml`: the `name` line in each. Then run `npm install` once to update `package-lock.json`.
3. The title of this README, and the repository name on GitHub.

Do step 2 before the first Render deploy if you can, because the service name becomes the web address.

## Files

```
app.config.json      The app's name and tagline
server.js            Web page, list of rooms, and relaying who is where
public/index.html    Scene and interface
public/app.js        Lobby, rooms, people, moving around, panels
public/level.js      The team room and its surroundings. Replace this file to change the place
public/avatar.js     The avatar figure (3D build and 2D portrait)
public/components.js Movement on every device, and smoothing of other people's avatars
public/visuals.js    Lighting, reflections, shadows and generated textures
public/avatars/      Avatar models
public/fonts/        Font for text in the 3D view (Roboto, Apache License 2.0)
```

Built with A-Frame 1.8 and the `ws` WebSocket library. No database and no accounts.
