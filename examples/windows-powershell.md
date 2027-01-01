# Windows and PowerShell

## Run

```powershell
npx @winccoa-tools-pack/oalint run `
  --check winccoa.example `
  --project-path C:\ws\Project `
  --format sarif `
  --out .\reports\oalint.sarif
```

## Diagnose dependencies

```powershell
npx @winccoa-tools-pack/oalint doctor
```
