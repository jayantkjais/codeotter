import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingPage } from "./onboarding-page";

const status = {
  completed: false, appUrl: "", hasPb: false, primaryProvider: "github", forges: {}, oauth: null, repos: [],
  s1: { provider: "none", model: "", baseUrl: "", hasKey: false },
  llm: { provider: "anthropic", model: "", baseUrl: "", hasKey: false },
  llmProviders: [{ id: "anthropic", label: "Anthropic" }, { id: "gemini", label: "Google Gemini" }, { id: "zeta", label: "Zeta Test" }, { id: "ollama", label: "Ollama (local)" }],
  localModels: { s1: [], llm: [] },
};

describe("Onboarding step 2 (Cloud APIs)", () => {
  afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });
  it("shows one System 1 box and the server's language model providers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(status)));
    window.history.replaceState(null, "", "/?step=2");
    const { container } = render(<OnboardingPage onComplete={() => {}} />);
    fireEvent.click(await screen.findByText("Cloud APIs (BYOK)"));
    expect(screen.getAllByText("System 1 Provider")).toHaveLength(1);
    expect(screen.getAllByText("Language Model (LLM) Provider")).toHaveLength(1);
    const selects = [...container.querySelectorAll("select")];
    expect(selects).toHaveLength(2);
    expect([...selects[1].options].map((o) => [o.value, o.textContent])).toEqual(status.llmProviders.map((p) => [p.id, p.label]));
    expect(screen.queryByText("Base URL")).toBeNull();
    fireEvent.change(selects[1], { target: { value: "ollama" } });
    expect(screen.getByText("Base URL")).toBeTruthy();
  });
  it("picks the provider from a labelled select", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(status)));
    render(<OnboardingPage onComplete={() => {}} />);
    const provider = await screen.findByLabelText("Provider");
    expect([...(provider as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["GitHub", "GitLab", "Forgejo", "Gitea", "Bitbucket", "Bitbucket Data Center", "Azure DevOps"]);
    fireEvent.change(provider, { target: { value: "gitlab" } });
    expect(screen.getByText("GitLab Connection")).toBeInTheDocument();
  });
  it("picks local models from labelled selects", async () => {
    const localModels = {
      s1: [{ id: "laya", label: "Laya typed-decisions", sizeMB: 455, status: "missing", info: "" }, { id: "kev", label: "Kev 0.8B", sizeMB: 828, status: "missing", info: "" }],
      llm: [{ id: "codereviewer", label: "CodeReviewer", sizeMB: 895, status: "missing" }, { id: "qwen-coder-7b", label: "Qwen2.5-Coder 7B", sizeMB: 4683, status: "missing" }],
    };
    const fetchMock = vi.fn(async (_input: string, _init?: RequestInit) => Response.json({ ...status, localModels }));
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/?step=2");
    render(<OnboardingPage onComplete={() => {}} />);
    const s1 = (await screen.findByLabelText("System 1 Model")) as HTMLSelectElement;
    const llm = screen.getByLabelText("Language Model (LLM)") as HTMLSelectElement;
    expect([...s1.options].map((o) => o.textContent)).toEqual(["Laya typed-decisions · 455 MB", "Kev 0.8B · 828 MB"]);
    fireEvent.change(s1, { target: { value: "laya" } });
    fireEvent.change(llm, { target: { value: "qwen-coder-7b" } });
    fireEvent.click(screen.getByText(/Next: Connect Repositories/));
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === "/api/onboarding/save-models")).toBe(true));
    const save = fetchMock.mock.calls.find(([u]) => u === "/api/onboarding/save-models");
    expect(JSON.parse(String(save?.[1]?.body))).toEqual({ s1: { provider: "laya" }, llm: { provider: "qwen-coder-7b" } });
  });
  it("adds a discovered repository only through its Add button", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => String(input).startsWith("/api/onboarding/repos")
      ? Response.json({ repos: [{ id: "acme/api", label: "acme/api", org: "acme" }, { id: "acme/web", label: "acme/web", org: "acme" }] })
      : Response.json(status)));
    window.history.replaceState(null, "", "/?step=3");
    render(<OnboardingPage onComplete={() => {}} />);
    fireEvent.click(await screen.findByText("acme/web"));
    expect(screen.queryByLabelText("Remove acme/web")).toBeNull();
    const add = screen.getAllByRole("button", { name: "Add" });
    expect(add).toHaveLength(1);
    fireEvent.click(add[0]);
    expect(screen.getByLabelText("Remove acme/web")).toBeInTheDocument();
  });
  it("shows why repository discovery failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => String(input).startsWith("/api/onboarding/repos") ? Response.json({ error: "Bad credentials" }, { status: 401 }) : Response.json(status)));
    window.history.replaceState(null, "", "/?step=3");
    render(<OnboardingPage onComplete={() => {}} />);
    expect(await screen.findByText("Bad credentials")).toBeInTheDocument();
    expect(screen.queryByText(/No repositories found/)).toBeNull();
  });
  it("shows a skeleton while the wizard loads", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const { container } = render(<OnboardingPage onComplete={() => {}} />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(/Loading/)).toBeNull();
  });
});
