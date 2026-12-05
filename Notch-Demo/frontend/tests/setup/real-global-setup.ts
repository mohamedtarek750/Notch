import { execFileSync } from "node:child_process";

export default function setup() {
  const python = process.env.T09A_PYTHON ?? "D:/adaptive-learning-platform/.venv/Scripts/python.exe";
  execFileSync(python, ["tests/setup/real_backend.py", "provision"], { stdio: "inherit" });
}
