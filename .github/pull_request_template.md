## What and why

<!-- The problem this solves and the approach. Link the issue if there is one. -->

## How it was tested

<!-- Commands you ran and what you checked by hand. CI runs unit, e2e, security, and image checks. -->

## Checklist

- [ ] Tests added or updated for the change (see [AGENTS.md](../AGENTS.md))
- [ ] Docs updated if behaviour, settings, or install steps changed, including the [website](https://hedgerow-garden.github.io) if it says something this changes
- [ ] A line under **Unreleased** in `CHANGELOG.md`, in the right section, if the `changelog` check asks for one; Security names any CVE or advisory fixed
- [ ] Domain code reaches the database and other outside services only through ports it declares, and only the API wires adapters into them ([ADR 0057](../docs/adr/0057-data-access-by-area.md))
- [ ] New web code is in its area's library of the right kind, and nothing in a `ui` library reaches the API ([ADR 0058](../docs/adr/0058-web-libraries-by-area.md))
- [ ] Any deliberate exception to [AGENTS.md](../AGENTS.md) is explained
