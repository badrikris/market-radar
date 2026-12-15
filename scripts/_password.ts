import readline from "node:readline";

/** Reads a password from MR_PASSWORD, a pipe (first line of stdin), or a hidden prompt. */
export async function readPassword(): Promise<string> {
  if (process.env.MR_PASSWORD) return process.env.MR_PASSWORD;
  if (!process.stdin.isTTY) {
    // Piped: first line of stdin.
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return "";
  }
  process.stdout.write("Password (min 12 characters, input hidden): ");
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve) => {
    let buf = "";
    const onData = (d: Buffer) => {
      for (const ch of d.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(buf);
          return;
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    process.stdin.on("data", onData);
  });
}
