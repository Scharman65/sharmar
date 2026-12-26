// Public iCal feed of a boat's busy time (26.12.2026). The secret link is the only key; an unknown link answers
// 404 without saying whether the boat exists.
import { exportCalendar } from "../services/calendar-export";

export default {
  async feed(ctx: any) {
    const file = String(ctx.params?.file || "");
    const token = file.endsWith(".ics") ? file.slice(0, -4) : file;
    const body = await exportCalendar(strapi.db.connection, token, new Date());
    if (body === null) {
      ctx.status = 404;
      ctx.set("Cache-Control", "no-store");
      ctx.body = "Not found";
      return;
    }
    ctx.status = 200;
    ctx.set("Content-Type", "text/calendar; charset=utf-8");
    ctx.set("Cache-Control", "private, max-age=300");
    ctx.set("X-Robots-Tag", "noindex");
    ctx.set("Content-Disposition", 'inline; filename="sharmar-boat.ics"');
    ctx.body = body;
  },
};
