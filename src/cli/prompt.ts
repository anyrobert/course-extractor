import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export async function promptLine(question: string): Promise<string> {
  if (!input.isTTY) {
    throw new Error(
      "Interactive prompts require a TTY stdin. Run in a normal terminal (not piped).",
    );
  }
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(question);
    return answer.trim();
  } finally {
    rl.close();
  }
}
