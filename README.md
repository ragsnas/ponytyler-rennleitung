# Pony Tyler Rennleitung

This is a Software for organising Goldsprint & Massenkaraoke Events.

The first version simply provides a webapp for the so called "Rennleitung" and the "DJ" to communicate the Races.


## How to Start

### Local Environment

If you have docker installed, you can start the dev setup with the bash script:

```
./start_dev.sh
```

### Prod (pi)

In production the whole stack (frontend, backend with the embedded MQTT broker, PostgreSQL) runs as
three docker containers on a Raspberry Pi, defined in `docker-compose.prod.yml`. The Pi usually has
no internet at the venue, so nothing is built or pulled there: the images are built on your
computer, copied to the Pi on a USB drive and loaded from a file.

| Port | Service                                      |
| ---- | -------------------------------------------- |
| 80   | Frontend (open `http://ponytyler.local`)     |
| 3000 | Backend API                                  |
| 3001 | MQTT broker (bike sensors connect here)      |

#### 1. Prepare the Pi (once, with internet)

Use a Raspberry Pi 4 or 5 with a **64-bit** OS (the images are built for `linux/arm64`).

1. Flash **Raspberry Pi OS Lite (64-bit)** with the
   [Raspberry Pi Imager](https://www.raspberrypi.com/software/). In the Imager's settings set the
   **hostname to `ponytyler`**, enable SSH, and set a user and WiFi/network.
   The frontend talks to the backend at `http://ponytyler.local:3000` (hardcoded in
   `ui/rl/src/environments/environment.prod.ts`), so the Pi must be reachable under that name.
   For another name or an IP address, change `apiUrl` there and rebuild the bundle.
2. Boot the Pi, connect it to the internet and log in (`ssh <user>@ponytyler.local`).
3. Update the system:
   ```bash
   sudo apt update && sudo apt full-upgrade -y
   ```
4. Install Docker Engine including the compose plugin (the only software needed on the Pi):
   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # use docker without sudo; log out and in again afterwards
   ```
5. Check the installation:
   ```bash
   docker --version
   docker compose version
   docker run --rm hello-world
   ```

Docker starts automatically on boot and the containers have `restart: always`, so the stack comes
back by itself after a power cycle. Do not install Node.js, PostgreSQL or nginx on the Pi, they are
all inside the images.

#### 2. Build the bundle (on your computer, with internet)

You need Docker with Buildx. If building for arm64 fails with an `exec format error`, register the
emulation once: `docker run --privileged --rm tonistiigi/binfmt --install arm64`.

```bash
./scripts/build-offline-bundle.sh
```

This writes `offline-bundle/` (images, `docker-compose.prod.yml`, `.env.example`,
`load-offline-bundle.sh`, the update service files and a `manifest.json` with version and
checksums). It also creates `ponytyler-update-<version>.zip` in the repo root (needs the `zip`
command), which is what you upload later to update the Pi (see [Updating](#updating-the-software-on-the-pi)).
For the first install, copy the whole folder to a USB drive and from there to the Pi,
e.g. to `~/ponytyler`.

#### 3. Start on the Pi (no internet needed)

```bash
cd ~/ponytyler
./load-offline-bundle.sh
```

The first run loads the images and creates `.env` from `.env.example`, then stops. Edit `.env`
(at least `DB_PASSWORD`, and set `NODE_ENV=production`) and run the script again. It starts the
stack and runs the database migrations. It also installs the update service (three systemd
units, asks for `sudo`) that makes updating from the UI possible. Then open `http://ponytyler.local`
from a device in the same network.

#### Operating

Run these in the bundle folder on the Pi:

```bash
docker compose -f docker-compose.prod.yml ps        # status
docker compose -f docker-compose.prod.yml logs -f backend
docker compose -f docker-compose.prod.yml down      # stop (keeps the data)
docker compose -f docker-compose.prod.yml up -d     # start again
```

The data lives in the `postgres-data` docker volume and survives updates; never run
`down -v` on the Pi, it deletes the database.

#### Updating the software on the Pi

Once the Pi has been set up as described above, updates need no USB stick and no terminal:

1. On your computer, run `./scripts/build-offline-bundle.sh`. It creates
   `ponytyler-update-<version>.zip` in the repo root.
2. Open the **Update** page (menu → Update) in the UI and upload that zip.
3. The Pi checks the zip, unpacks it and restarts. On startup it loads the new images, starts the
   stack and runs the database migrations. This can take several minutes; the page keeps checking
   and shows "Update installed" once the Pi is back, or the install log if something went wrong.

The upload endpoint has no authentication: anyone in the same network can install an update.
Progress and errors are also in `~/ponytyler/updates/install.log` (result in `updates/status`).
If an update fails the Pi keeps its previous compose file as `docker-compose.prod.yml.bak`.
Details of how it works: [DOCKER.md](DOCKER.md#updating-from-the-ui-update-page).

The very first install, and a Pi where the update service is not installed yet, still go the manual
way: copy the new bundle folder (or at least `images-arm64.tar` and `docker-compose.prod.yml`) to the
Pi and run `./load-offline-bundle.sh` again.

More details (networking, troubleshooting): [DOCKER.md](DOCKER.md).
