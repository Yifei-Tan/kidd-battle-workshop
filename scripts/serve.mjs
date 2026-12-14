import { spawn } from "node:child_process";
// A validated card implementation changes both server rules and browser assets.
function launch() {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "server/index.ts", ...process.argv.slice(2)],
    {
      stdio: "inherit",
      windowsHide: true,
      env: { ...process.env, PTCG_SUPERVISED: "1" },
    },
  );
  const stop = () => child.kill("SIGTERM");
  process.once("SIGTERM", stop);
  child.once("exit", (code) => {
    process.off("SIGTERM", stop);
    if (code === 75) launch();
    else process.exitCode = code ?? 1;
  });
}
launch();
