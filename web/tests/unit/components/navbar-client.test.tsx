import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NavbarClient } from "@/components/navbar-client";

// Mocks
const pushMock = vi.fn();
const usePathnameMock = vi.fn(() => "/");
const useSearchParamsMock = vi.fn(() => new URLSearchParams());
vi.mock("next/navigation", () => ({
  usePathname: () => usePathnameMock(),
  useSearchParams: () => useSearchParamsMock(),
  useRouter: () => ({
    push: pushMock,
  }),
}));

// 預設回傳 true（jsdom 中 effect 於 render 後同步執行，等同已 hydrate），
// 供 disabled gate 測試改寫回傳值
const useHydratedMock = vi.fn(() => true);
vi.mock("@/hooks/use-hydrated", () => ({
  useHydrated: () => useHydratedMock(),
}));

vi.mock("@/components/logo", () => ({
  Logo: () => <div data-testid="logo">Logo</div>,
}));

vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: () => <button>ThemeToggle</button>,
}));

const mockNavItems = [
  { href: "/", label: "Home" },
  { href: "/blog", label: "Blog" },
];

const mockAdminUser = {
  email: "admin@example.com",
  roleName: "Administrator",
};

const fetchMock = vi.fn<typeof fetch>();

/** 後台入口 API 的回應。 */
function adminEntryResponse(adminUser: typeof mockAdminUser | null): Response {
  return Response.json({ success: true, data: { adminUser } });
}

describe("NavbarClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset().mockImplementation(async () => adminEntryResponse(null));
    vi.stubGlobal("fetch", fetchMock);
    usePathnameMock.mockReturnValue("/");
    useSearchParamsMock.mockReturnValue(new URLSearchParams());
    useHydratedMock.mockReturnValue(true);
  });

  it("renders navigation items", () => {
    render(<NavbarClient navItems={mockNavItems} />);
    expect(screen.getByTestId("logo")).toBeInTheDocument();
    expect(screen.getAllByText("Blog")[0]).toBeInTheDocument(); // Desktop and Mobile might both render, or hidden via css? 
    // The component renders desktop nav and mobile nav separately. Desktop is visible lg:flex. Mobile is in drawer?
    // Actually mobile menu is conditional on state `open`.
    // So initially only desktop nav items.
    expect(screen.getByText("Home")).toBeInTheDocument();
  });

  it("handles search submission", async () => {
    render(<NavbarClient navItems={mockNavItems} />);
    
    const searchInput = screen.getByPlaceholderText("搜尋...");
    await userEvent.type(searchInput, "react");
    await userEvent.keyboard("{Enter}");

    expect(pushMock).toHaveBeenCalledWith("/search?q=react");
  });

  it("管理者身分取得前不顯示後台入口，取得後顯示「後台」與「登出」", async () => {
    fetchMock.mockResolvedValue(adminEntryResponse(mockAdminUser));

    render(<NavbarClient navItems={mockNavItems} />);
    expect(screen.queryByText("後台")).toBeNull();

    expect(await screen.findByText("後台")).toBeInTheDocument();
    expect(screen.getByText("登出")).toBeInTheDocument();
    expect(screen.getAllByText("admin@example.com").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Administrator").length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/session/admin-entry", { cache: "no-store" });
  });

  it.each([
    ["網路錯誤", () => Promise.reject(new Error("offline"))],
    ["限流", () => Promise.resolve(new Response("{}", { status: 429 }))],
  ])("取得身分遇到%s時維持隱藏並記錄，不重試", async (_name, respond) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockImplementation(respond);

    render(<NavbarClient navItems={mockNavItems} />);

    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.queryByText("後台")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("toggles mobile menu", async () => {
    render(<NavbarClient navItems={mockNavItems} />);

    // Find toggle button (hidden on desktop)
    const toggleBtn = screen.getByLabelText("切換選單");
    await userEvent.click(toggleBtn);

    // Now mobile menu should be rendered
    // In mobile menu, we render nav items again
    // But how to distinguish?
    // Mobile menu wrapper has "lg:hidden".
    // We can check if "Blog" count increased?
    // Initial: 1 (Desktop). After open: 2 (Desktop + Mobile).
    expect(screen.getAllByText("Blog")).toHaveLength(2);
  });

  it("applies dark mode contrast classes to NavLink", () => {
    const { container } = render(<NavbarClient navItems={mockNavItems} />);
    
    // Find nav links (desktop nav)
    const navLinks = container.querySelectorAll("nav a");
    expect(navLinks.length).toBeGreaterThan(0);
    
    // Check that inactive links have dark mode contrast classes with accent hover
    const blogLink = Array.from(navLinks).find(link => link.textContent === "Blog");
    expect(blogLink).toBeInTheDocument();
    // Inactive links should have dark:text-base-500 for better contrast
    expect(blogLink?.className).toContain("dark:text-base-500");
    expect(blogLink?.className).toContain("dark:hover:text-accent-400");
  });

  it("applies accent color to active NavLink", () => {
    // Home is active since usePathname returns "/"
    const { container } = render(<NavbarClient navItems={mockNavItems} />);
    
    const navLinks = container.querySelectorAll("nav a");
    const homeLink = Array.from(navLinks).find(link => link.textContent === "Home");
    expect(homeLink).toBeInTheDocument();
    // Active links should have accent color and semibold
    expect(homeLink?.className).toContain("text-accent-600");
    expect(homeLink?.className).toContain("dark:text-accent-400");
    expect(homeLink?.className).toContain("font-semibold");
  });

  it("disables the search input and submit button before hydration", () => {
    useHydratedMock.mockReturnValue(false);

    render(<NavbarClient navItems={mockNavItems} />);

    const searchInput = screen.getByPlaceholderText("搜尋...") as HTMLInputElement;
    expect(searchInput.disabled).toBe(true);
    expect((screen.getByLabelText("搜尋") as HTMLButtonElement).disabled).toBe(true);
  });

  it("reflects the q query param in the search input when on /search", () => {
    usePathnameMock.mockReturnValue("/search");
    useSearchParamsMock.mockReturnValue(new URLSearchParams("q=hello"));

    render(<NavbarClient navItems={mockNavItems} />);

    const searchInput = screen.getByPlaceholderText("搜尋...") as HTMLInputElement;
    expect(searchInput.value).toBe("hello");
  });

  it("clears the search input when navigating away from /search", () => {
    usePathnameMock.mockReturnValue("/search");
    useSearchParamsMock.mockReturnValue(new URLSearchParams("q=hello"));

    const { rerender } = render(<NavbarClient navItems={mockNavItems} />);

    const searchInput = screen.getByPlaceholderText("搜尋...") as HTMLInputElement;
    expect(searchInput.value).toBe("hello");

    usePathnameMock.mockReturnValue("/");
    useSearchParamsMock.mockReturnValue(new URLSearchParams());
    rerender(<NavbarClient navItems={mockNavItems} />);

    expect(searchInput.value).toBe("");
  });
});

