"""Create the deployment build context from the current verified worktree."""
import hashlib
import io
import subprocess
import tarfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
output = root / "apps/web/.review-data/final-checkpoints/phase-08/source.tar.gz"
paths = subprocess.check_output(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=root)
root_files = {"package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json"}
web_files = {"package.json", "tsconfig.json", "next.config.js", "postcss.config.js", "tailwind.config.js"}
app_dirs = {"cli", "web"}
package_dirs = {"schema", "state-engine", "recovery-engine"}

output.parent.mkdir(parents=True, exist_ok=True)
with tarfile.open(output, "w:gz") as archive:
    for name in sorted(set(paths.decode().split("\0"))):
        parts = name.split("/")
        if not name or any(part.startswith(".") or part == "__pycache__" for part in parts):
            continue
        selected = (
            name in root_files or name.startswith("ops/vps/")
            or (len(parts) >= 3 and parts[0] == "packages" and parts[1] in package_dirs and parts[2] in {"src", "package.json", "tsconfig.json"})
            or (len(parts) >= 3 and parts[0] == "apps" and parts[1] in app_dirs
                and parts[2] in (web_files | {"src", "public", "prisma", "scripts"}))
        )
        path = root / name
        if not selected or not path.is_file() or path.is_symlink():
            continue
        data = path.read_bytes()
        if path.suffix in {".sh", ".conf", ".yml"} or path.name == "Dockerfile":
            data = data.replace(b"\r\n", b"\n")
        entry = tarfile.TarInfo(name)
        entry.size = len(data)
        entry.mode = 0o644
        archive.addfile(entry, io.BytesIO(data))

print(f"{hashlib.sha256(output.read_bytes()).hexdigest()}  {output.name}")
