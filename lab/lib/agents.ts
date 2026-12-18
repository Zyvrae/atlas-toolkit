export interface AgentItem {
  id: string;
  action: string;
  label: string;
  title: string;
  details: string;
  palette: [string, string, string];
}

export const AGENTS: AgentItem[] = [
  {
    id: "01",
    action: "DETECT",
    label: "AGENT 01 · DETECT",
    title: "SENTINEL",
    details:
      "Reads requests and logs, flags the attack and its CWE. gpt-oss-20b. AbuseIPDB, VirusTotal.",
    palette: ["#0b3b36", "#137a63", "#3be0a4"],
  },
  {
    id: "02",
    action: "ANALYSE",
    label: "AGENT 02 · ANALYSE",
    title: "IMMUNOLOGIST",
    details:
      "Builds the antibody: attack pattern and exploit test. gpt-oss-120b. NVD, OSV, KEV, EPSS.",
    palette: ["#2a1144", "#7b2cbf", "#e0568f"],
  },
  {
    id: "03",
    action: "PATCH",
    label: "AGENT 03 · PATCH",
    title: "BLUE AGENT",
    details: "Writes the smallest fix that closes the hole. Gemini 4 Hydrogen.",
    palette: ["#0a1d44", "#1b58a6", "#38bdf8"],
  },
  {
    id: "04",
    action: "ATTACK",
    label: "AGENT 04 · ATTACK",
    title: "RED AGENT",
    details:
      "Tries to bypass the fix, different AI family from Blue. gpt-oss-120b.",
    palette: ["#3f0a17", "#991b2e", "#f43f5e"],
  },
  {
    id: "05",
    action: "VERIFY",
    label: "AGENT 05 · VERIFY",
    title: "VERIFIER",
    details:
      "Runs the real exploit in a sandbox; ships only if it fails. Vercel Sandbox.",
    palette: ["#2f2b12", "#84802a", "#a3e635"],
  },
  {
    id: "06",
    action: "SHARE",
    label: "AGENT 06 · SHARE",
    title: "NETWORK",
    details:
      "Turns the antibody into a rule and protects every other app. qwen3.8-27b. Semgrep, GitHub.",
    palette: ["#23144a", "#6d28d9", "#2dd4bf"],
  },
];
