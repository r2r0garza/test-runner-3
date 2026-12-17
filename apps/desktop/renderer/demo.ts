import { defaultStates, normalize, type Application } from "../config.ts";
export type { Application };
export const envs = ["Dev", "Test"],
  priorities = ["High", "Medium", "Low"];

export const apps: Application[] = [
  "Storefront",
  "Admin Portal",
  "Payments",
].map((name) => {
  const id = name.toLowerCase().replace(" ", "-"),
    base = "https://github.com/orange/" + id;
  return {
    tags: [],
    states: defaultStates,
    match: "any",
    fields: [],
    name,
    dev: `https://dev.${id}.example.com`,
    test: `https://test.${id}.example.com`,
    id,
    team: "Team Orange",
    ado: `https://dev.azure.com/orange/${id}`,
    owner: "Custom.QAOwner",
    defaultQA: base + "-qa",
    front: base + "-web",
    back: base + "-api",
    qa: base + "-qa",
  };
});
const demoTags = [
  "storefront release-dec-2026 checkout",
  "admin permissions",
  "payments checkout",
  "storefront-app cart",
  "admin release-dec-2026",
  "payments retry",
  "storefront-release-1 search",
  "admin notifications",
  "payments refunds",
  "storefront shipping",
  "storefront release-dec-2026 orders",
  "admin audit",
  "payments release-dec-2026",
  "storefront-app release-dec-2026",
  "admin session",
  "payments checkout",
  "delivery",
  "",
];
export const tickets = [
  "Add guest checkout flow",
  "Fix role permissions on user edit",
  "Support Apple Pay at checkout",
  "Cart total incorrect after discount",
  "Export user list to CSV",
  "Retry failed payment transactions",
  "Update product search filters",
  "Fix duplicate email notifications",
  "Display refund status",
  "Save shipping preferences",
  "Order history pagination",
  "Filter audit logs by date",
  "Validate billing address",
  "Add product image zoom",
  "Fix session timeout redirect",
  "Apply gift card balance",
  "Remember delivery method",
  "Update inventory badges",
].map((title, i) => ({
  index: i,
  tags: demoTags[i].split(" ").filter(Boolean),
  title,
  id: 4826 - i * 3,
  app: [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 0, 1, 2, 0, 1, 2, 0, 0][i],
  env: +[1, 3, 5, 8, 9, 11, 13].includes(i),
  priority: [0, 0, 1, 0, 2, 1, 1, 2][i % 8],
  bug: [1, 3, 7, 14].includes(i),
}));
export type Ticket = (typeof tickets)[number] & Partial<Pick<import("../profile").LiveTicket, "jobId" | "workspace" | "attempts">> & { baseJobId?: string };
function demoFields(t: Ticket) {
  return {
    Priority: ["High", "Medium", "Low"][t.priority],
    Platform: t.id % 2 ? "Mobile" : "Web",
  };
}
export function qualifies(
  t: Ticket,
  { tags, match, fields }: Pick<Application, "tags" | "match" | "fields">,
) {
  const values = Object.entries(demoFields(t));
  if (
    !fields.every(([name, value]) =>
      values.some(
        ([k, v]) =>
          normalize(k) === normalize(name) && normalize(v) === normalize(value),
      ),
    )
  )
    return false;
  if (!tags?.length) return true;
  const has = (tag: string) =>
    t.tags.some((v) => normalize(v) === normalize(tag));
  return match === "all" ? tags.every(has) : tags.some(has);
}
export const flows = [
  [
    "Cart",
    "Continue as guest",
    "Shipping address",
    "Let shoppers check out without creating an account.",
  ],
  [
    "Users",
    "Edit roles",
    "Role permissions",
    "Allow administrators to edit permissions for an existing user.",
  ],
  [
    "Checkout",
    "Apple Pay",
    "Confirm payment",
    "Offer Apple Pay on supported devices.",
  ],
  [
    "Cart",
    "Apply 10% discount",
    "Total: $90.00",
    "Recalculate a $100 cart after applying a discount.",
  ],
  [
    "Users",
    "Export CSV",
    "users.csv ready",
    "Export the filtered user list with column headers.",
  ],
  [
    "Transactions",
    "Retry payment",
    "Retry submitted",
    "Retry a failed transaction without creating a duplicate charge.",
  ],
  [
    "Products",
    "Filter by availability",
    "In stock only",
    "Limit search results to available products.",
  ],
  [
    "Notifications",
    "Send test email",
    "1 email delivered",
    "Send just one message for each notification.",
  ],
  [
    "Refunds",
    "View refund",
    "Refund pending",
    "Show the latest status of a pending refund.",
  ],
  [
    "Shipping",
    "Save preferences",
    "Preferences saved",
    "Remember the preferred shipping address.",
  ],
  [
    "Orders",
    "Next page",
    "Orders 11–20",
    "Show the next ten orders without repeating previous results.",
  ],
  [
    "Audit log",
    "Filter by today",
    "Today’s events",
    "Restrict audit events to the selected date.",
  ],
  [
    "Billing",
    "Validate address",
    "Postal code required",
    "Reject billing addresses missing a postal code.",
  ],
  [
    "Products",
    "Zoom image",
    "Enlarged product image",
    "Show a larger product photo without leaving the page.",
  ],
  [
    "Session",
    "Expire session",
    "Sign in",
    "Redirect expired sessions to the sign-in screen.",
  ],
  [
    "Checkout",
    "Apply gift card",
    "Balance applied",
    "Apply available gift credit before payment.",
  ],
  [
    "Delivery",
    "Save express delivery",
    "Express delivery selected",
    "Keep the selected delivery speed for the next order.",
  ],
  [
    "Products",
    "Refresh inventory",
    "Low stock",
    "Display a warning when fewer than five units remain.",
  ],
];
export const agents = ["Claude Code", "GitHub Copilot CLI", "Codex"],
  providers = ["Azure CLI (az)", "REST API"];
export const phases = [
  "Waiting",
  "Preparing repo",
  "Opening worktree",
  "Reading ticket",
  "Reviewing PRs",
  "Exploring app",
  "Checking result",
  "Ready for review",
];
