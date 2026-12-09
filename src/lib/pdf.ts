import { inr } from "./pricing";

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
  min: number;
  max: number;
  total: number;
}

export async function downloadProposal(d: ProposalData) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();
  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, 210, 36, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(22);
  doc.text("CaterX", 16, 18);
  doc.setFontSize(11);
  doc.text("Catering Proposal", 16, 27);
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(12);
  let y = 50;
  const row = (k: string, v: string) => {
    doc.setFont("helvetica", "bold");
    doc.text(k, 16, y);
    doc.setFont("helvetica", "normal");
    doc.text(v, 70, y);
    y += 9;
  };
  row("Prepared for", d.contactName + (d.businessName ? ` (${d.businessName})` : ""));
  row("Phone", d.phone);
  row("Event date", d.eventDate);
  row("Location", d.location);
  row("Event type", d.eventType);
  row("Guests", `${d.guests} pax`);
  row("Menu", `${d.diet} · ${d.format}`);
  y += 6;
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.8);
  doc.line(16, y, 194, y);
  y += 12;
  row("Price per plate", `Rs ${d.min} - Rs ${d.max}`);
  row("Estimated total", inr(d.total).replace("₹", "Rs "));
  y += 8;
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(
    doc.splitTextToSize(
      "Includes FSSAI-licensed partner kitchen, packaging/buffet setup and delivery. A 30% deposit confirms your booking. Final menu is shared after the kitchen and event details are confirmed.",
      178,
    ),
    16,
    y,
  );
  doc.save(`CaterX-Proposal-${d.contactName.replace(/\s+/g, "-")}.pdf`);
}
