# Releasing the robot app

The game reaches robots as a Reachy Mini app, installed from a Hugging Face Space. This repository's `main`
goes to a private staging Space; its latest release tag goes to the public Space.

| Space | Visibility | Takes |
|---|---|---|
| `cpoisson/reachy_mini_potion_lab_staging` (created by the first staging deployment) | private | `main` |
| [cpoisson/reachy_mini_potion_lab](https://huggingface.co/spaces/cpoisson/reachy_mini_potion_lab) | public | the latest tag `v<version>` |

The app's Python code is in `app/`. `app/scripts/deploy.sh` takes the app and the game (`web/`, `content/`)
from the same commit on GitHub, puts them together in a temporary folder and uploads it. Your checkout is
not used and does not change. Run it with `hf auth login` done.

1. **Staging**: `app/scripts/deploy.sh staging`, then install the app from the staging Space on the robot and
   play it. It has the same package name as the public app: it replaces it on that robot.
2. **Tag** the commit of `main` that passed: `git tag v0.7.3 <commit>`, then `git push origin v0.7.3`. The tag's
   version becomes the app's version. The first tag must be above 0.7.2, the last version released without one.
3. **Prod**: `app/scripts/deploy.sh prod` deploys the highest `v*` tag.

To roll back, delete the faulty tag on GitHub and deploy prod again. This works back to the first tag. To go
back to 0.7.2, revert the Space to its commit on Hugging Face.
