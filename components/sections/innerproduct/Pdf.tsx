"use client";
import jsPDF from "jspdf";
import { cdnImg } from "@/lib/cdn";

interface PdfFileProps {
  selections: any;
  activeId: string;
  category?: string;
  ipRating: string;
  cutout: string;
  description?: string[];
  notes?: string[];
  extraSpecs?: Record<string, string>;
  imageUrl?: string;
  applicationImageUrl?: string;
}

// Fetches image bytes ourselves and loads them into an <img> via a same-origin
// blob: URL, rather than pointing <img> straight at the remote URL. Product/logo
// images on this page are also rendered elsewhere as plain <img>/next/image
// (no crossOrigin) — if the browser has already cached a non-CORS response for
// that exact URL, a later `Image` with crossOrigin="anonymous" can silently
// reuse it and taint the canvas, making toDataURL() throw. A blob: URL never
// crosses an origin boundary at the canvas layer, so it can't be tainted.
//
// `cache: "no-store"` is required too, not just belt-and-braces: R2's public
// URLs don't send `Vary: Origin`, so a plain <img> load done earlier on the
// same page (no CORS request) can leave a cached response the browser then
// incorrectly reuses for this CORS `fetch()`, which fails with a CORS error
// even though the server would've answered a fresh request correctly.
const loadImageViaBlob = async (url: string): Promise<HTMLImageElement> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch image (${res.status}): ${url}`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new window.Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Failed to decode image"));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

// Helper to convert an image URL or source path to Base64. Also returns the
// source's natural pixel dimensions so callers can fit it into a box without
// stretching/compressing it off its real aspect ratio.
export const getBase64FromUrl = async (
  url: string
): Promise<{ dataUrl: string; width: number; height: number }> => {
  const img = await loadImageViaBlob(url);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  ctx?.drawImage(img, 0, 0);
  return { dataUrl: canvas.toDataURL("image/png"), width: img.width, height: img.height };
};

// Fits a `srcW`x`srcH` image into a `boxW`x`boxH` box without distorting its
// aspect ratio (like CSS `object-fit: contain`), centered within the box.
function containFit(
  srcW: number,
  srcH: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(boxW / srcW, boxH / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: boxX + (boxW - w) / 2, y: boxY + (boxH - h) / 2, w, h };
}

// Helper to fetch custom TTF fonts cleanly from GitHub source to prevent unicode cmap errors
const fetchFontAsBinaryString = async (url: string): Promise<string> => {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary); // Returns base64 string readable by jsPDF
};

type ParamRow = [string, string];

export const PdfFile = async ({
  selections,
  activeId,
  category = "",
  ipRating,
  cutout,
  description = [],
  notes = [],
  extraSpecs = {},
  imageUrl,
  applicationImageUrl,
}: PdfFileProps) => {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;

  const textDark: [number, number, number] = [20, 20, 20];
  const textGrey: [number, number, number] = [100, 100, 100];
  const lineGrey: [number, number, number] = [210, 210, 210];

  // Load and add custom un-subsetted Poppins Fonts dynamically to resolve cmap error
  try {
    const poppinsRegularBase64 = await fetchFontAsBinaryString(
      "https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-Regular.ttf"
    );
    const poppinsBoldBase64 = await fetchFontAsBinaryString(
      "https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-Bold.ttf"
    );

    doc.addFileToVFS("Poppins-Normal.ttf", poppinsRegularBase64);
    doc.addFileToVFS("Poppins-Bold.ttf", poppinsBoldBase64);

    doc.addFont("Poppins-Normal.ttf", "Poppins", "normal");
    doc.addFont("Poppins-Bold.ttf", "Poppins", "bold");
  } catch (error) {
    console.error("Failed to load custom Poppins font assets, falling back to basic system fonts.", error);
  }

  // Set default global font family context
  const fontName = doc.getFontList()["Poppins"] ? "Poppins" : "helvetica";

  const finalNotes = notes.length > 0 ? notes : [
    "All dimensions are in millimeters (mm) and are subject to change without prior notice.",
    "Technical parameters are measured under standard test conditions.",
    "Electrical and optical tolerances of the fixture are within ±10%.",
    "Color temperature (CCT) tolerance is ±200K"
  ];

  // ── 1. HEADER — full logo lockup left, "PRODUCT DATASHEET" pill right, black divider ──
  const logoY = 7;
  const logoH = 26; // 2x the original 11mm
  const headerCenterY = logoY + logoH / 2;
  try {
    // Full, uncropped lockup (icon + "LEDLUM" + "BEYOND BRIGHT" all baked in
    // as pixels), drawn at its real aspect ratio so it's never stretched.
    const logo = await getBase64FromUrl(cdnImg("/images/logo/LEDLUM-Logo-black.png"));
    const logoW = logoH * (logo.width / logo.height);
    doc.addImage(logo.dataUrl, 'PNG', margin, logoY, logoW, logoH);
  } catch (e) {
    console.warn("Logo failed to load", e);
  }

  doc.setFont(fontName, "bold");
  doc.setFontSize(10);
  const pillLabel = "PRODUCT DATASHEET";
  const pillTextWidth = doc.getTextWidth(pillLabel);
  const pillW = pillTextWidth + 16;
  const pillH = 10;
  const pillX = pageWidth - margin - pillW;
  const pillY = headerCenterY - pillH / 2; // vertically centered against the logo
  doc.setFillColor(0, 0, 0);
  doc.roundedRect(pillX, pillY, pillW, pillH, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.text(pillLabel, pillX + pillW / 2, pillY + pillH / 2 + 1, { align: "center" });

  doc.setFillColor(0, 0, 0);
  doc.rect(0, 33, pageWidth, 1, 'F'); // moved down from 26 to clear the now-taller logo

  // ── 2. DESCRIPTION — bullets left, product photo + model number right ──
  const descHeadingY = 45; // shifted +7 with the divider
  const imgBoxY = 41;
  const imgBoxH = 62;
  doc.setFont(fontName, "bold");
  doc.setFontSize(12);
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  doc.text("Description", margin, descHeadingY);

  let leftY = descHeadingY + 8;
  doc.setFont(fontName, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(textGrey[0], textGrey[1], textGrey[2]);
  const descColWidth = 108;
  const extraSpec = (...labels: string[]): string | undefined => {
    const wanted = labels.map((label) => label.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const entry = Object.entries(extraSpecs).find(([label]) =>
      wanted.includes(label.toLowerCase().replace(/[^a-z0-9]/g, ""))
    );
    return entry?.[1] || undefined;
  };
  const parameterValue = (...values: (string | undefined | null)[]): string =>
    values.find((value) =>
      typeof value === "string" &&
      value.trim() !== "" &&
      !["-", "n/a", "na"].includes(value.trim().toLowerCase())
    )?.trim() || "__";
  const specValue = (...labels: string[]) => parameterValue(extraSpec(...labels));
  const descriptionPoints = description
    .flatMap((item) => item.split(/(?<=[.!?])\s+/))
    .map((item) => item.trim())
    .filter(Boolean);
  const featureDescription = extraSpec("Feature");
  if (featureDescription && !descriptionPoints.some((item) => item.toLowerCase().includes(featureDescription.toLowerCase()))) {
    descriptionPoints.push(featureDescription);
  }
  const technicalDescription = [
    selections.watts && `${selections.watts} wattage`,
    selections.cct && `${selections.cct} CCT`,
    ipRating && `${ipRating} protection`,
    selections.dimensions && `${selections.dimensions} dimensions`,
  ].filter(Boolean).join(", ");
  if (technicalDescription && !descriptionPoints.some((item) => item.toLowerCase().includes(technicalDescription.toLowerCase()))) {
    descriptionPoints.push(technicalDescription);
  }
  const constructionDetails = [
    extraSpec("PCB") && `PCB ${extraSpec("PCB")}`,
    extraSpec("No of LEDs/Mtr") && `${extraSpec("No of LEDs/Mtr")} LEDs per metre`,
    extraSpec("Roll", "Roll Length") && `${extraSpec("Roll", "Roll Length")} roll`,
  ].filter(Boolean).join(", ");
  if (constructionDetails && !descriptionPoints.some((item) => item.toLowerCase().includes(constructionDetails.toLowerCase()))) {
    descriptionPoints.push(`Construction details: ${constructionDetails}`);
  }
  const descriptionFallbacks = [
    "Designed to provide efficient, dependable illumination for a range of architectural and commercial spaces.",
    "Thoughtful design and quality materials bring together practical performance and a clean, contemporary appearance.",
    "Refer to the parameter tables below for product-specific details and technical specifications.",
  ];
  while (descriptionPoints.length < 3) {
    descriptionPoints.push(descriptionFallbacks[descriptionPoints.length]);
  }
  const descriptionFillers = [
    "Created to complement its surroundings while delivering consistent, comfortable light.",
    "Suitable for considered lighting schemes in residential, commercial, and architectural settings.",
  ];
  const drawDescriptionPoint = (item: string) => {
    const wrapped = doc.splitTextToSize(`•  ${item}`, descColWidth);
    doc.text(wrapped, margin, leftY);
    leftY += wrapped.length * 4 + 3;
  };
  descriptionPoints.slice(0, 3).forEach(drawDescriptionPoint);
  descriptionFillers.forEach((item) => {
    const wrapped = doc.splitTextToSize(`•  ${item}`, descColWidth);
    const nextY = leftY + wrapped.length * 4 + 3;
    if (nextY <= imgBoxY + imgBoxH + 10) {
      drawDescriptionPoint(item);
    }
  });

  const imgBoxX = margin + descColWidth + 12;
  const imgBoxW = pageWidth - margin - imgBoxX;
  try {
    const productImg = await getBase64FromUrl(
      imageUrl || `https://placehold.co/400x400/FFF/31343C?text=${activeId}`
    );
    const pad = 5;
    // contain-fit, not stretch — keeps the real product photo's proportions
    const fit = containFit(
      productImg.width,
      productImg.height,
      imgBoxX + pad,
      imgBoxY + pad,
      imgBoxW - pad * 2,
      imgBoxH - pad * 2
    );
    doc.addImage(productImg.dataUrl, 'PNG', fit.x, fit.y, fit.w, fit.h);
  } catch (e) {
    console.warn("Product image failed to load", e);
  }
  doc.setFont(fontName, "bold");
  doc.setFontSize(13);
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  doc.text(activeId, imgBoxX + imgBoxW / 2, imgBoxY + imgBoxH + 9, { align: "center" });
  const rightY = imgBoxY + imgBoxH + 15;

  // ── 3. Divider ──
  let sectionY = Math.max(leftY, rightY) + 4;
  doc.setDrawColor(lineGrey[0], lineGrey[1], lineGrey[2]);
  doc.setLineWidth(0.3);
  doc.line(margin, sectionY, pageWidth - margin, sectionY);
  sectionY += 10;

  // ── 4. Product-specific parameters (two columns) ──
  const feature = parameterValue(extraSpec("Feature"), description.join(" "));
  const featureValue = (pattern: RegExp) => feature.match(pattern)?.[0];
  const cutValue =
    feature.match(/\b(?:cuttable(?:\s+at)?\s+|cut\s*(?:at\s*)?)(\d+(?:\.\d+)?\s*(?:mm|cm|m|meters?|metres?))\b/i)?.[1] ||
    feature.match(/\b(\d+(?:\.\d+)?\s*(?:mm|cm|m|meters?|metres?))\s*cut\b/i)?.[1];
  const categoryName = category.toLowerCase();
  const isNeon = categoryName.includes("neon");
  const isStripLight =
    !isNeon &&
    !categoryName.includes("driver") &&
    categoryName.includes("strip") &&
    categoryName.includes("light");

  let leftHeading = "General Parameters";
  let rightHeading = "Technical Parameters";
  let generalRows: ParamRow[];
  let technicalRows: ParamRow[];

  if (isNeon) {
    rightHeading = "";
    generalRows = [
      ["Wattage", parameterValue(selections.watts, extraSpec("Wattage", "Wattage/Mtr", "Watts"))],
      ["Model", activeId],
      ["Size", parameterValue(extraSpec("Size", "Dimension"), featureValue(/\b\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*mm\b/i), selections.dimensions)],
      ["Roll", parameterValue(extraSpec("Roll", "Roll Length"), featureValue(/\b\d+(?:\.\d+)?\s*(?:mt|m|meters?|metres?)\s*(?:per\s+)?roll\b/i))],
      ["PCB", specValue("PCB", "PCB Width")],
      ["LMNS / LED", specValue("LMNS / LED", "Lumens / LED", "Lumens/LED")],
    ];
    technicalRows = [
      ["Life Time", specValue("Life Time", "Lifetime", "Life Time (hrs)")],
      ["IP Rating", parameterValue(ipRating)],
      ["No of LEDs/Mtr", specValue("No of LEDs/Mtr", "LEDs/Mtr", "LEDs per Meter")],
      ["Cut", parameterValue(extraSpec("Cut", "Cutting Length"), cutValue)],
      ["Voltage", parameterValue(selections.voltage, extraSpec("Voltage"), featureValue(/\b\d+(?:\.\d+)?\s*V\b/i))],
      ["CCT", parameterValue(selections.cct)],
    ];
  } else if (isStripLight) {
    leftHeading = "Strip Light Parameters";
    rightHeading = "Profile Parameters";
    generalRows = [
      ["PCB width", specValue("PCB width", "PCB")],
      ["CCT", parameterValue(selections.cct)],
      ["W/M", parameterValue(selections.watts, extraSpec("Wattage/Mtr", "Wattage", "Watts"))],
      ["IP Rating", parameterValue(ipRating)],
      ["CRI", parameterValue(selections.cri)],
      ["Accessories", specValue("Accessories")],
      ["Available lengths", specValue("Available lengths", "Available length", "Length")],
      ["Lumens (LED)", parameterValue(extraSpec("LMNS / LED", "Lumens (LED)"), selections.luminous)],
      ["Profile Mounting type", specValue("Profile Mounting type", "Profile Mounting Type", "Mounting type")],
    ];
    technicalRows = [
      ["Mounting", specValue("Mounting", "Profile Mounting")],
      ["Model", specValue("Profile Model", "Profile")],
      ["Dimension", specValue("Profile Dimension")],
      ["IP Rating", specValue("Profile IP Rating")],
      ["Material", specValue("Profile Material", "Material")],
      ["Size", specValue("Profile Size", "Profile Length")],
    ];
  } else {
    generalRows = [
      ["Mounting", specValue("Mounting", "Mounting Type")],
      ["Model", activeId],
      ["Dimension", parameterValue(selections.dimensions, extraSpec("Dimension", "Size"))],
      ["Cut-out", parameterValue(cutout, extraSpec("Cut-out", "Cutout", "Cutout Size", "Cut-out Size"))],
      ["LED Chip", parameterValue(selections.ledChip, extraSpec("LED Chip", "Powered by"))],
      ["SDCM", specValue("SDCM", "SDCM (MacAdam Ellipse)")],
      ["Life Time", specValue("Life Time", "Lifetime", "Life Time (hrs)")],
      ["IP Rating", parameterValue(ipRating)],
      ["Operating Temperature", specValue("Operating Temperature", "Operating Temp")],
      ["Body Colour", parameterValue(selections.bodyColor, extraSpec("Body Colour", "Body Color"))],
      ["Material", specValue("Material")],
    ];

    technicalRows = [
      ["Wattage", parameterValue(selections.watts, extraSpec("Wattage", "Watts", "Wattage/Mtr", "Watt"))],
      ["Delivered Lumens", parameterValue(selections.luminous, extraSpec("Delivered Lumens", "Luminous Flux", "Lumens"))],
      ["Beam angle", parameterValue(selections.beamAngles, extraSpec("Beam angle", "Beam Angle"))],
      ["Tilt", specValue("Tilt")],
      ["CRI", parameterValue(selections.cri, extraSpec("CRI"))],
      ["CCT", parameterValue(selections.cct)],
      ["Voltage", parameterValue(selections.voltage, extraSpec("Voltage"))],
      ["Frequency", specValue("Frequency")],
      ["Control gear location", specValue("Control gear location", "Control Gear Location")],
      ["Powerfactor", specValue("Powerfactor", "Power Factor", "Powerfactor")],
      ["Driver Efficiency", specValue("Driver Efficiency", "Driver efficiency")],
    ];
    const displayedSpecLabels = new Set([
      "mounting", "mountingtype", "dimension", "size", "cutout", "cutoutsize", "ledchip",
      "poweredby", "sdcm", "sdcmmacadamellipse", "lifetime", "lifetimehrs", "iprating",
      "operatingtemperature", "operatingtemp", "bodycolour", "bodycolor", "material",
      "wattage", "watts", "wattagemtr", "watt", "deliveredlumens", "luminousflux", "lumens",
      "beamangle", "tilt", "cri", "cct", "voltage", "frequency", "controlgearlocation",
      "powerfactor", "driverefficiency",
    ]);
    Object.entries(extraSpecs).forEach(([label, value]) => {
      if (!displayedSpecLabels.has(label.toLowerCase().replace(/[^a-z0-9]/g, ""))) {
        technicalRows.push([label, parameterValue(value)]);
      }
    });
  }

  const leftColX = margin;
  const rightColX = 110;
  const colWidth = 88;
  const colonOffset = 34;
  const valueOffset = 40;

  doc.setFont(fontName, "bold");
  doc.setFontSize(11);
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  doc.text(leftHeading, leftColX, sectionY);
  if (rightHeading) doc.text(rightHeading, rightColX, sectionY);

  const drawParamRow = (x: number, y: number, [label, value]: ParamRow) => {
    doc.setFont(fontName, "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(textGrey[0], textGrey[1], textGrey[2]);
    doc.text(label, x, y);
    doc.text(":", x + colonOffset, y);
    doc.setTextColor(textDark[0], textDark[1], textDark[2]);
    const wrapped = doc.splitTextToSize(String(value), colWidth - valueOffset);
    doc.text(wrapped, x + valueOffset, y);
    return wrapped.length;
  };

  let leftRowY = sectionY + 8;
  generalRows.forEach((row) => {
    const lines = drawParamRow(leftColX, leftRowY, row);
    leftRowY += Math.max(lines, 1) * 4 + 3.5;
  });

  let rightRowY = sectionY + 8;
  technicalRows.forEach((row) => {
    const lines = drawParamRow(rightColX, rightRowY, row);
    rightRowY += Math.max(lines, 1) * 4 + 3.5;
  });

  // ── 5. Application image and notes ──
  const lowerSectionY = Math.max(leftRowY, rightRowY) + 4;
  doc.setDrawColor(lineGrey[0], lineGrey[1], lineGrey[2]);
  doc.line(margin, lowerSectionY, pageWidth - margin, lowerSectionY);

  const lowerContentY = lowerSectionY + 8;
  const hasApplicationImage = Boolean(applicationImageUrl);
  const applicationX = margin;
  const applicationY = lowerContentY;
  const applicationW = 68;
  const applicationH = Math.max(0, Math.min(58, pageHeight - 12 - applicationY - 5));
  const notesX = hasApplicationImage ? applicationX + applicationW + 10 : margin;
  const notesWidth = pageWidth - margin - notesX;

  if (applicationImageUrl) {
    try {
      const applicationImage = await getBase64FromUrl(applicationImageUrl);
      const fit = containFit(
        applicationImage.width,
        applicationImage.height,
        applicationX + 2,
        applicationY + 2,
        applicationW - 4,
        applicationH - 4
      );
      doc.addImage(applicationImage.dataUrl, "PNG", fit.x, fit.y, fit.w, fit.h);
    } catch (error) {
      console.warn("Application image failed to load", error);
    }
  }

  let notesY = lowerContentY + 10;
  doc.setFont(fontName, "bold");
  doc.setFontSize(10);
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  doc.text("Note:-", notesX, notesY);
  const notesStartY = notesY + 5.5;
  notesY = notesStartY;
  const footerTop = pageHeight - 12;
  const notesBottomY = footerTop - 3;
  const noteFontSizes = [8, 7.5, 7, 6.5, 6, 5.5];
  let noteFontSize = noteFontSizes[noteFontSizes.length - 1];
  let noteLineHeight = noteFontSize * 0.475;
  let noteGap = 1;
  doc.setFont(fontName, "normal");
  for (const candidateSize of noteFontSizes) {
    const candidateLineHeight = candidateSize * 0.475;
    const candidateGap = Math.max(1, candidateSize * 0.2);
    doc.setFontSize(candidateSize);
    const requiredHeight = finalNotes.reduce((height, note) => {
      const wrapped = doc.splitTextToSize(`•  ${note}`, notesWidth);
      return height + wrapped.length * candidateLineHeight + candidateGap;
    }, 0);
    if (notesStartY + requiredHeight <= notesBottomY) {
      noteFontSize = candidateSize;
      noteLineHeight = candidateLineHeight;
      noteGap = candidateGap;
      break;
    }
  }

  doc.setFont(fontName, "normal");
  doc.setFontSize(noteFontSize);
  doc.setTextColor(textGrey[0], textGrey[1], textGrey[2]);
  finalNotes.forEach((note) => {
    const wrapped = doc.splitTextToSize(`•  ${note}`, notesWidth);
    doc.text(wrapped, notesX, notesY);
    notesY += wrapped.length * noteLineHeight + noteGap;
  });

  // ── 6. FOOTER ──
  doc.setFillColor(0, 0, 0);
  doc.rect(0, pageHeight - 12, pageWidth, 12, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.text("LEDLUM Lighting Pvt. Ltd.", margin, pageHeight - 5);
  doc.setFont(fontName, "bold");
  doc.text("www.ledlumlighting.com", pageWidth - margin, pageHeight - 5, { align: "right" });

  doc.save(`${activeId}-Datasheet.pdf`);
};
