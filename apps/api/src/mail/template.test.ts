import { expect, it } from "vitest";
import { renderEmail } from "./template.tsx";

const content = {
  locale: "es" as const,
  title: "Te han invitado a <Mirador>",
  body: "Únete como Administrator.",
  action: { label: "Aceptar invitación", url: "https://tower.test/invitations/accept?token=abc" },
  messageId: "m-1",
};

it("renders the link in both versions and escapes what people typed", async () => {
  const { html, text } = await renderEmail(content);
  expect(html).toContain('lang="es"');
  expect(html).toContain(`href="${content.action.url}"`);
  expect(html).toContain("&lt;Mirador&gt;");
  expect(text).toContain(content.action.url);
  expect(text).toContain("Ref: m-1");
});
