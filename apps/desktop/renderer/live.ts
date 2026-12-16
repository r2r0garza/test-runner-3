import type { Ticket as ProviderTicket } from "../integrations";
import type { Ticket } from "./demo";
export function liveTicket(ticket: ProviderTicket, app: number): Ticket {
  return { ...ticket, app, env: ticket.environment, priority: 0, bug: false, index: 0 } as Ticket;
}
