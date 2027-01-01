# Picture Check

## Purpose and scope

The built-in `winccoa.pictures` check finds oversized files and unexpected
file extensions in a WinCC OA project's `pictures` directory. It recursively
scans regular files without WinCC OA, image libraries or external tools. It
does not validate image contents, detect unused images or modify files.

## Run

```powershell
oalint run --check winccoa.pictures --project-path C:\ws\Project `
  --format sarif --out .\reports\pictures.sarif
```

By default, files may be at most 1,048,576 bytes. The allowed extensions are
`bmp`, `xpm`, `jpg`, `png`, `svg`, `jpeg`, `gif`, `mng`, `ico` and `wmf`;
comparison is case-insensitive. A file exactly at the limit passes.

The generic runner's `checkOptions` can set `maxBytes` to a non-negative safe
integer and `extensions` to a non-empty array of alphanumeric extensions
without dots. For example:

```typescript
registry.run(manifest, {
  cwd: projectRoot,
  checkOptions: { maxBytes: 2097152, extensions: ['png', 'jpg'] },
});
```

Unknown or invalid options are configuration errors. The CLI currently has
no mechanism to provide check options; CLI runs use the defaults.

## Results and limitations

### `pictures.extension`

**What it checks:** The file extension against the configured allowlist.

**Why it matters:** WinCC OA installations and image consumers can reject
unsupported or unsafe picture types.

**Good defaults:** Use `bmp`, `xpm`, `jpg`, `png`, `svg`, `jpeg`, `gif`,
`mng`, `ico` or `wmf`. Use lower-case extensions without a leading dot.

**Do not exceed:** The configured allowlist. For a narrow UI package,
restrict to the formats actually used instead of adding arbitrary extensions.

**Repair:** Rename or convert the file to an allowed format, or add the
format intentionally to `checkOptions.extensions` and document why it is
required.

### `pictures.max-size`

**What it checks:** Immediate file size against `maxBytes`.

**Why it matters:** Oversized images increase package and runtime resource use.

**Good defaults:** `1,048,576` bytes per file.

**Do not exceed:** A justified project limit; avoid silent changes to a
globally larger limit.

**Repair:** Compress or resize the picture or raise `maxBytes` only when the
larger asset has a documented use case.

- `pictures.max-size`: file exceeds the configured byte limit.
- `pictures.extension`: extension is missing or not allowed.
- Both rules report warnings with project-relative locations. The
  `picture-files` metric counts scanned files. No score is calculated.
- The project path must be a directory. A missing `pictures` directory means
  an empty scan. Symbolic links are not followed; a `pictures` path that is
  not a directory is an execution error.
- Read failures are execution errors rather than clean results. Image validity
  and actual file type are not checked.

## Tests

From the repository root, run:

```powershell
node --import tsx scripts/run-node-tests.ts test/checks/pictures
```
