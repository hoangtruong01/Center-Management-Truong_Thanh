import type { Metadata } from "next";
import { ALL_ITEMS, HOME, itemsOf, pageTitle, type NavRole } from "@/lib/navigation";

/** Các đường dẫn của trang [[...section]]; `ownPages` là mục có trang riêng bên cạnh. */
export const sectionParams = (role: NavRole, ownPages: string[] = []) =>
  [...itemsOf(role).map((item) => item.section), ALL_ITEMS]
    .filter((section) => !ownPages.includes(section))
    .map((section) => ({ section: section === HOME ? [] : [section] }));

export const sectionMetadata =
  (role: NavRole) =>
  async ({ params }: { params: Promise<{ section?: string[] }> }): Promise<Metadata> => ({
    title: pageTitle(role, (await params).section?.[0] ?? HOME),
  });
