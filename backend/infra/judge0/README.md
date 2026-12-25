# Judge0 on a Linux VM (Task 7)

Judge0 is the sandbox that runs students' code. It lives on its **own machine**, away from the API and the database,
because it executes untrusted programs. This folder sets it up, and `npm run judge0:poc` then measures and attacks it
so we learn the truth before building the submission pipeline on top of it.

```
 your laptop / the Arena API  ── HTTP + X-Auth-Token ──►  Judge0 VM
                                                           ├─ API server (Rails)
                                                           ├─ workers  (isolate sandbox, one run each)
                                                           ├─ Redis    (Judge0's own queue, not ours)
                                                           └─ Postgres (Judge0's own results, not ours)
```

## 1. Choose the machine

- **x86-64 (amd64)**, Ubuntu **22.04 LTS**. Judge0 1.13.1 is documented for 22.04.
- **At least 2 CPU cores and 4 GB RAM** (4 cores is comfortable). Disk 30 GB.
- Do **not** use a 1 GB micro instance. The database, Redis and every running program need memory.
- **ARM machines** (for example Oracle's free Ampere instances): the official Judge0 image may be amd64 only. Check before
  you commit: `docker manifest inspect judge0/judge0:1.13.1 | grep architecture`. If `arm64` is not listed, use an x86 VM.
- It must run **nothing else you care about**: Judge0's containers are `privileged`, which is what the sandbox needs.
  Treat this VM as disposable: no other secrets, no other projects, no personal SSH keys on it.

## 2. Switch the machine to cgroup v1 (Ubuntu 22.04)

Judge0 1.13.1 does not work on cgroup v2: **every submission returns "Internal Error"**. This is also why it fails on
Docker Desktop for Mac and on WSL2.

```bash
stat -fc %T /sys/fs/cgroup/        # "cgroup2fs" = v2 (needs fixing), "tmpfs" = v1 (fine)
sudo nano /etc/default/grub        # set: GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=0"
ls /etc/default/grub.d/            # on cloud images a file here can override your edit; check it too
sudo update-grub && sudo reboot
stat -fc %T /sys/fs/cgroup/        # must now print "tmpfs"
```

## 3. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"     # then log out and back in
docker run --rm hello-world
```

## 4. Put the kit on the VM and run it

```bash
git clone https://github.com/FluxHarsh/vision-cse.git
cd vision-cse && git checkout harsh/arena
cd backend/infra/judge0
./setup.sh --dry-run                # writes judge0.conf and .env only. Read them.
./setup.sh --bind 127.0.0.1         # starts everything and runs a smoke test (print(6*7) must give 42)
```

`setup.sh` refuses to continue on cgroup v2, generates random secrets (kept in `judge0.conf`, which is git-ignored),
sets the worker count to *cores minus 1*, and starts Judge0. Run it again any time: it keeps your secrets.

### Who can reach the API: choose carefully

| `--bind` | Reachable from | Use it for |
| --- | --- | --- |
| `127.0.0.1` (default) | only this VM. You reach it through an SSH tunnel | **the proof of concept** (nothing is exposed) |
| a private address such as `10.0.0.5` | other machines on the same private network | production: the API server and Judge0 in one private network |
| `0.0.0.0` | every interface, including the internet | **never** without a cloud firewall allowing only your API server |

**Docker bypasses `ufw`.** Docker publishes ports by editing the firewall itself, so `ufw deny 2358` does *not* protect a
published port. Binding to a private address (above) plus the cloud provider's own firewall (security list or security
group allowing only the API server's address) are the controls that actually work. The auth token is a second layer,
not the first.

## 5. Run the proof of concept

On your **laptop**, open a tunnel (leave it running) and put the two values that `setup.sh` printed into `backend/.env`:

```bash
ssh -L 2358:127.0.0.1:2358 YOUR_USER@VM_ADDRESS
```
```bash
# backend/.env
JUDGE0_URL=http://127.0.0.1:2358
JUDGE0_AUTH_TOKEN=<the token setup.sh printed>
```
```bash
cd backend
npm run judge0:poc -- --quick        # about a minute: correctness, limits, sandbox checks
npm run judge0:poc                   # the full run: also the burst, large files and CPU contention (several minutes)
```

The result is **`judge0-poc-report.md`**. Send me its *Summary* section and every row marked **FAIL**.

> **Warning.** The proof of concept runs hostile programs (fork bomb, memory hog, 50 MB output flood), sends hundreds of
> submissions at once, and leaves them in Judge0's database. Run it **only** against this dedicated VM.
> `--skip-stress` skips the fork bomb. Exit code 2 means at least one check failed.

## 6. How to read the report

| You see | It means | What we do |
| --- | --- | --- |
| **FAIL** in *Sandbox safety* | a student program could read a secret, reach the network, or write to the system | **Stop.** Do not accept student code until it is fixed |
| **FAIL** "API refuses requests without the auth token" | anyone who can reach the port can run code on your VM | fix the binding/firewall/token before anything else |
| **FAIL** "maximum problem limits are accepted" | Judge0 refuses limits our problem editor allows | raise the `MAX_*` ceiling in the template, or lower what the editor allows |
| Burst: *Rejected* with HTTP 503 | Judge0's own queue (default 100) filled up | this is why we put our own queue in front (decision D5, Task 9) |
| Contention: wall inflation above x1.3 | more workers than free cores, so honest solutions would get false Time Limit Exceeded | lower `COUNT` in `judge0.conf` and restart |
| Large stdin or stdout stops working at N MB | the real ceiling for test-file sizes | sets the numbers for decision D35 |
| "How memory overuse is reported" | Judge0 has **no** Memory Limit Exceeded status; it shows as a runtime error | we infer MLE from the memory used (Task 8) |
| Syntax error in Python or JavaScript is a *Runtime Error* | only compiled languages (C++, Java) produce *Compilation Error* | the verdict mapping must treat both as "student error" |
| Languages are old (Python 3.8, Node 12, GCC 9) | the default image ships old compilers | decide whether to use the "Extra" image (`--image`), see decision D46 |

## 7. Operating it

```bash
docker compose ps                    # health of the four containers
docker compose logs -f workers       # what the sandbox is doing
docker compose restart workers       # after changing COUNT in judge0.conf
docker compose down                  # stop (data kept); add -v to ALSO delete stored submissions
docker system df                     # disk use
```

- **Judge0 keeps every submission forever** (source code, input, output) in its Postgres. At contest scale this grows by
  gigabytes, so Task 9 adds a pruning job. Until then watch `docker system df`.
- **Results can be lost.** The callback to our webhook is tried 3 times with a 5 s timeout, then dropped. Task 9's
  reconciler asks Judge0 for results that never arrived.
- **Rotate the token:** `./setup.sh --regenerate` (after `docker compose down -v`), then update `JUDGE0_AUTH_TOKEN` everywhere.
- **Keep the VM patched** (`sudo apt update && sudo apt upgrade`), and check Judge0's security advisories before each contest.

## 8. Files here

| File | Purpose |
| --- | --- |
| `setup.sh` | checks the machine, writes the config, starts Judge0, runs a smoke test |
| `judge0.conf.template` | the settings we chose, each with a reason. Everything else is Judge0's default |
| `docker-compose.yml` | the official v1.13.1 file, with the API bound to `${JUDGE0_BIND}` |
| `judge0.conf`, `.env` | **generated, git-ignored, contain secrets** |
