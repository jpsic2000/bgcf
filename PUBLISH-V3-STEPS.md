# Publishing BGCF v3 — the commands you run

Everything in `Downloads\bgcf-v2\` is updated and verified. What is left needs your accounts, so it
needs you. Run these from **Windows**, not from any VM — your npm login and GitHub credentials live
there.

> The folder is still called `bgcf-v2`. That name never reaches npm or GitHub: the package name comes
> from `package.json` (`bgcf`) and the repo from the remote you set. Rename the folder if it bothers
> you; nothing depends on it.

---

## 0. Confirm it is green on your machine first

```powershell
cd C:\Users\jsico\Downloads\bgcf-v2
npm test
node bin\bgcf-validate.mjs examples\*.bgcf.json
python tools\test\teeth.py
```

Expect `core: 44/44 passed`, the three adapter either passing or **SKIPPED** (it is an optional peer
dependency), no `ERROR` lines from the examples, and `teeth: 37/37 mutations caught`.

To make the adapter suite actually run rather than skip, point it at the three build already on the
site:

```powershell
$env:THREE_PATH="C:\Users\jsico\Downloads\sicolistudios-home\format\lib\three.module.js"
node test\three.test.mjs      # 14/14
```

`tools\test\schema_check.py` needs `jsonschema` 4.x; the version on this machine may be 3.2.0, which
lacks `Draft202012Validator`. `pip install -U jsonschema` if you want to run it — it passes, I ran it
elsewhere.

---

## 1. GitHub

`package.json` already points at `https://github.com/jpsic2000/bgcf`. There is **no git repo in the
folder yet** — I deliberately did not create one, so the first commit carries your name and not a
placeholder from a VM.

Create the repo on GitHub first (empty, no README, no licence — the folder has both), then:

```powershell
cd C:\Users\jsico\Downloads\bgcf-v2
git init
git branch -M main
git add -A
git commit -m "BGCF v3: rigid bodies and joints"
git remote add origin https://github.com/jpsic2000/bgcf.git
git push -u origin main
```

If you have the GitHub CLI, it creates and pushes in one step:

```powershell
gh repo create jpsic2000/bgcf --public --source=. --remote=origin --push
```

`.gitignore` covers `node_modules/` and `*.tgz`. Check `git status` before committing if you want to
see exactly what goes up.

---

## 2. npm

```powershell
cd C:\Users\jsico\Downloads\bgcf-v2
npm whoami                      # npm login if this errors
npm publish --access public
```

The tarball is **10 files, 34.5 kB**: `src/`, `bin/`, `schema/bgcf-v3.schema.json`, `SPEC.md`,
`README.md`, `LICENSE`. Not the tests, not the corpus, and **not** the withdrawn v2 schema — it stays
in the repo for reference but shipping it would invite someone to validate a v3 file against it.

I verified the tarball installs and that all four documented entry points resolve from it:

| import | result |
|---|---|
| `bgcf` | `VERSION 3`, `load()` returns a Machine |
| `bgcf/validate` | `validate()` runs |
| `bgcf/schema` | the v3 schema, titled "Battlegrounds Creation Format v3" |
| `npx bgcf-validate` | the CLI runs |

**On the name:** `bgcf` was unclaimed when this was first checked, but I could not re-check — the npm
registry is blocked from here. If `npm publish` comes back saying the name is taken, the fallback is
`@sicolistudios/bgcf`, which also needs `"publishConfig": { "access": "public" }`. Tell me and I will
change it.

Version 3.0.0 is the **first** publish, not an update. Neither v1 nor v2 ever reached the registry,
which is lucky: nobody has to be told that two versions are withdrawn.

---

## 3. SchemaStore (optional, and do it after step 2)

One PR to `github.com/SchemaStore/schemastore`, adding the block in
`schemastore-insert-block.json` to `src/api/json/catalog.json`, alphabetically.

**This step depends on step 4.** The entry points at
`https://sicolistudios.com/format/schema/bgcf-v3.schema.json`, which is a 404 right now. Deploy the
site first or the PR will fail review.

---

## 4. The site still documents v2 — this is a loose end, not a blocker

`sicolistudios.com/format/` is the homepage in `package.json` and the "read the spec" link in the
README. It currently serves the v2 page, the v2 schema and a v2 `lib/`.

I put `bgcf-v3.schema.json` into `sicolistudios-home\format\schema\` so it is staged for your next
Cloudflare Pages deploy, and `_headers` already serves `/format/*` with
`Access-Control-Allow-Origin: *`, so it will be fetchable by outside tools once it is live.

Still v2 and **not** done:

- `format/index.html` — the human-readable spec page
- `format/lib/*.js` — the browser copy of the reference library, which is the v2 reader
- `format/examples/*` — v2 files
- `format/validate` — the browser validator

npm and GitHub do not depend on any of it. Say the word and I will bring the page, the library and
the examples up to v3 as a separate job.
