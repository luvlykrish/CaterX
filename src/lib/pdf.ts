import type { jsPDF } from "jspdf";
import logoUrl from "@/assets/logo.png";
import { estimateDisclosure, inr, type BudgetEstimate } from "./pricing";

export interface ProposalMenu {
  headline: string;
  mealFormat: string;
  items: Array<{ course: string; name: string; description?: string }>;
}

type RGB = [number, number, number];

// Mirrors the website theme in src/styles.css (oklch tokens converted to sRGB).
const C = {
  deep: [74, 16, 52] as RGB, // --hero
  emerald: [228, 16, 98] as RGB, // --primary
  mint: [253, 238, 244] as RGB, // --secondary
  mintLine: [246, 196, 214] as RGB, // light tint of --primary for text on dark
  amber: [235, 146, 84] as RGB, // --amber
  ink: [48, 30, 42] as RGB, // --foreground
  muted: [118, 96, 110] as RGB, // --muted-foreground
  line: [241, 224, 232] as RGB, // --border
  white: [255, 255, 255] as RGB,
};

const fillC = (doc: jsPDF, c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
const textC = (doc: jsPDF, c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
const drawC = (doc: jsPDF, c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
const rs = (amount: number) => inr(amount).replace("₹", "Rs ");

async function loadLogo(): Promise<{ data: string; ratio: number } | null> {
  try {
    const blob = await (await fetch(logoUrl)).blob();
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const ratio = await new Promise<number>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth / img.naturalHeight);
      img.onerror = reject;
      img.src = data;
    });
    return { data, ratio };
  } catch {
    return null;
  }
}

export interface ProposalData {
  contactName: string;
  businessName?: string;
  phone: string;
  eventDate: string;
  location: string;
  guests: number;
  eventType: string;
  diet: string;
  format: string;
  setup?: string;
  menu?: ProposalMenu | null;
  estimate: BudgetEstimate | null;
}

export async function downloadProposal(d: ProposalData) {
  const [{ jsPDF }, logo] = await Promise.all([import("jspdf"), loadLogo()]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const LEFT = 16;
  const RIGHT = 194;
  const WIDTH = RIGHT - LEFT;
  const BOTTOM = 270;
  const ref = `CX-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const issued = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  const drawContinuationBand = () => {
    fillC(doc, C.deep);
    doc.rect(0, 0, 210, 12, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    textC(doc, C.white);
    doc.text("CaterX Proposal (continued)", LEFT, 7.5);
    doc.text(ref, RIGHT, 7.5, { align: "right" });
  };

  let y = 0;
  const ensure = (height: number) => {
    if (y + height > BOTTOM) {
      doc.addPage();
      drawContinuationBand();
      y = 24;
    }
  };

  const sectionTitle = (title: string) => {
    ensure(14);
    fillC(doc, C.amber);
    doc.rect(LEFT, y - 4.5, 2.5, 6.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    textC(doc, C.deep);
    doc.text(title, LEFT + 6, y);
    y += 9;
  };

  // Header band with logo
  fillC(doc, C.deep);
  doc.rect(0, 0, 210, 62, "F");
  fillC(doc, C.emerald);
  doc.circle(206, -2, 34, "F");
  doc.circle(150, 70, 22, "F");
  fillC(doc, C.amber);
  doc.rect(0, 62, 210, 1.5, "F");

  fillC(doc, C.white);
  doc.roundedRect(LEFT, 14, 38, 32, 4, 4, "F");
  if (logo) {
    const maxW = 30;
    const maxH = 24;
    const w = Math.min(maxW, maxH * logo.ratio);
    const h = w / logo.ratio;
    doc.addImage(logo.data, "PNG", LEFT + (38 - w) / 2, 14 + (32 - h) / 2, w, h);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    textC(doc, C.deep);
    doc.text("CaterX", LEFT + 19, 33, { align: "center" });
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  textC(doc, C.white);
  doc.text("CaterX Proposal", 62, 29);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  textC(doc, C.mintLine);
  doc.text("Your event plan, with a menu tailored to your guests", 62, 38);

  doc.setFontSize(8.5);
  doc.text("REFERENCE", RIGHT, 22, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  textC(doc, C.white);
  doc.text(ref, RIGHT, 28, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  textC(doc, C.mintLine);
  doc.text(`Issued ${issued}`, RIGHT, 35, { align: "right" });

  // Stat chips
  y = 80;
  const chips: Array<[string, string]> = [
    ["Guests", `${d.guests} pax`],
    ["Event", d.eventType],
    ["Diet", d.diet],
    ["Format", d.format],
  ];
  const chipGap = 4;
  const chipW = (WIDTH - chipGap * 3) / 4;
  chips.forEach(([label, value], i) => {
    const x = LEFT + i * (chipW + chipGap);
    fillC(doc, C.mint);
    doc.roundedRect(x, y, chipW, 20, 3, 3, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    textC(doc, C.muted);
    doc.text(label.toUpperCase(), x + 4, y + 7);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    textC(doc, C.deep);
    doc.text(value, x + 4, y + 15, { maxWidth: chipW - 8 });
  });
  y += 30;

  // Event details card
  sectionTitle("Event details");
  const details: Array<[string, string]> = [
    ["Prepared for", d.contactName + (d.businessName ? ` (${d.businessName})` : "")],
    ["Phone", d.phone],
    ["Event date", d.eventDate],
    ["Location", d.location],
  ];
  if (d.setup) details.push(["Service setup", d.setup]);
  doc.setFontSize(10);
  const detailRows = details.map(([label, value]) => {
    doc.setFont("helvetica", "bold");
    const lines = doc.splitTextToSize(value, WIDTH - 50);
    return { label, lines, height: lines.length * 5 + 4 };
  });
  const cardH = detailRows.reduce((sum, r) => sum + r.height, 0) + 4;
  ensure(cardH + 4);
  fillC(doc, C.white);
  drawC(doc, C.line);
  doc.setLineWidth(0.3);
  doc.roundedRect(LEFT, y, WIDTH, cardH, 4, 4, "FD");
  let rowY = y + 8;
  detailRows.forEach((r) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    textC(doc, C.muted);
    doc.text(r.label, LEFT + 6, rowY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    textC(doc, C.ink);
    doc.text(r.lines, LEFT + 46, rowY);
    rowY += r.height;
  });
  y += cardH + 10;

  // Requested menu with descriptions
  if (d.menu) {
    sectionTitle("Your requested menu");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    textC(doc, C.ink);
    doc.text(doc.splitTextToSize(d.menu.headline, WIDTH), LEFT, y);
    y += 5.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    textC(doc, C.muted);
    doc.text(`${d.menu.mealFormat} · ${d.menu.items.length} dishes`, LEFT, y);
    y += 8;

    for (const item of d.menu.items) {
      doc.setFontSize(9);
      const descLines = item.description ? doc.splitTextToSize(item.description, WIDTH - 10) : [];
      const blockH = 11 + descLines.length * 4.5 + 3;
      ensure(blockH);
      fillC(doc, C.emerald);
      doc.rect(LEFT, y - 3.5, 1.2, blockH - 4, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      textC(doc, C.emerald);
      doc.text(item.course.toUpperCase(), LEFT + 5, y);
      doc.setFontSize(11);
      textC(doc, C.ink);
      doc.text(item.name, LEFT + 5, y + 5);
      if (descLines.length) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        textC(doc, C.muted);
        doc.text(descLines, LEFT + 5, y + 10);
      }
      y += blockH;
    }
    y += 4;
  }

  // Price card
  ensure(40);
  fillC(doc, C.mint);
  drawC(doc, C.emerald);
  doc.setLineWidth(0.4);
  doc.roundedRect(LEFT, y, WIDTH, 26, 4, 4, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  textC(doc, C.muted);
  doc.text("PRICE PER PLATE", LEFT + 6, y + 8);
  doc.text("ESTIMATED TOTAL", RIGHT - 6, y + 8, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  textC(doc, C.deep);
  doc.text(d.estimate ? `${d.estimate.source === "lowest_rate" ? "From " : ""}${rs(d.estimate.min)}${d.estimate.min !== d.estimate.max ? ` - ${rs(d.estimate.max)}` : ""}` : "Quote needed", LEFT + 6, y + 19);
  doc.setFontSize(12);
  textC(doc, C.emerald);
  doc.text(d.estimate ? `${d.estimate.source === "lowest_rate" ? "From " : ""}${rs(d.estimate.totalMin)}${d.estimate.totalMin !== d.estimate.totalMax ? ` - ${rs(d.estimate.totalMax)}` : ""}` : "Quote needed", RIGHT - 6, y + 19, { align: "right" });
  y += 36;

  // Next steps
  sectionTitle("What happens next");
  const steps: Array<[string, string]> = [
    ["Caterer review", "Verified partner caterers see your request and menu, then send their quotes."],
    ["Confirm booking", "Choose a caterer and confirm the final price and payment terms."],
    ["Final menu", "The final menu is confirmed with your caterer before the event day."],
  ];
  const stepGap = 4;
  const stepW = (WIDTH - stepGap * 2) / 3;
  ensure(38);
  steps.forEach(([title, text], i) => {
    const x = LEFT + i * (stepW + stepGap);
    fillC(doc, C.white);
    drawC(doc, C.line);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, stepW, 32, 3, 3, "FD");
    fillC(doc, C.amber);
    doc.circle(x + 7, y + 7, 3.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    textC(doc, C.white);
    doc.text(String(i + 1), x + 7, y + 8.4, { align: "center" });
    doc.setFontSize(10);
    textC(doc, C.ink);
    doc.text(title, x + 4, y + 16);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    textC(doc, C.muted);
    doc.text(doc.splitTextToSize(text, stepW - 8), x + 4, y + 21);
  });
  y += 40;

  ensure(14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  textC(doc, C.muted);
  doc.text(
    doc.splitTextToSize(
      `${d.estimate ? estimateDisclosure(d.estimate.source) : "A caterer quote is needed to determine the price."} Menus vary and custom dishes or other extras may cost more. Confirm the final menu, allergens, price and payment terms with your caterer.`,
      WIDTH,
    ),
    LEFT,
    y,
  );

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    drawC(doc, C.line);
    doc.setLineWidth(0.3);
    doc.line(LEFT, 282, RIGHT, 282);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    textC(doc, C.muted);
    doc.text(`CaterX · ${ref}`, LEFT, 287);
    doc.text(`Page ${page} of ${pageCount}`, RIGHT, 287, { align: "right" });
  }

  doc.save(`CaterX-Proposal-${d.contactName.replace(/\s+/g, "-")}.pdf`);
}
