// ISO 3166-1 numeric → name + alpha-2. Subset that's most relevant for
// the demo. Add more as needed.

export const ISO_COUNTRIES: Record<number, { name: string; code: string }> = {
  4: { name: "Afghanistan", code: "AF" },
  36: { name: "Australia", code: "AU" },
  40: { name: "Austria", code: "AT" },
  56: { name: "Belgium", code: "BE" },
  76: { name: "Brazil", code: "BR" },
  124: { name: "Canada", code: "CA" },
  152: { name: "Chile", code: "CL" },
  156: { name: "China", code: "CN" },
  170: { name: "Colombia", code: "CO" },
  191: { name: "Croatia", code: "HR" },
  196: { name: "Cyprus", code: "CY" },
  203: { name: "Czechia", code: "CZ" },
  208: { name: "Denmark", code: "DK" },
  233: { name: "Estonia", code: "EE" },
  246: { name: "Finland", code: "FI" },
  250: { name: "France", code: "FR" },
  276: { name: "Germany", code: "DE" },
  300: { name: "Greece", code: "GR" },
  344: { name: "Hong Kong", code: "HK" },
  348: { name: "Hungary", code: "HU" },
  352: { name: "Iceland", code: "IS" },
  356: { name: "India", code: "IN" },
  360: { name: "Indonesia", code: "ID" },
  364: { name: "Iran", code: "IR" },
  368: { name: "Iraq", code: "IQ" },
  372: { name: "Ireland", code: "IE" },
  376: { name: "Israel", code: "IL" },
  380: { name: "Italy", code: "IT" },
  392: { name: "Japan", code: "JP" },
  398: { name: "Kazakhstan", code: "KZ" },
  408: { name: "DPRK", code: "KP" },
  410: { name: "South Korea", code: "KR" },
  428: { name: "Latvia", code: "LV" },
  440: { name: "Lithuania", code: "LT" },
  442: { name: "Luxembourg", code: "LU" },
  458: { name: "Malaysia", code: "MY" },
  470: { name: "Malta", code: "MT" },
  484: { name: "Mexico", code: "MX" },
  528: { name: "Netherlands", code: "NL" },
  554: { name: "New Zealand", code: "NZ" },
  578: { name: "Norway", code: "NO" },
  608: { name: "Philippines", code: "PH" },
  616: { name: "Poland", code: "PL" },
  620: { name: "Portugal", code: "PT" },
  643: { name: "Russia", code: "RU" },
  682: { name: "Saudi Arabia", code: "SA" },
  702: { name: "Singapore", code: "SG" },
  703: { name: "Slovakia", code: "SK" },
  705: { name: "Slovenia", code: "SI" },
  710: { name: "South Africa", code: "ZA" },
  724: { name: "Spain", code: "ES" },
  752: { name: "Sweden", code: "SE" },
  756: { name: "Switzerland", code: "CH" },
  760: { name: "Syria", code: "SY" },
  792: { name: "Türkiye", code: "TR" },
  804: { name: "Ukraine", code: "UA" },
  784: { name: "UAE", code: "AE" },
  826: { name: "United Kingdom", code: "GB" },
  840: { name: "United States", code: "US" },
  860: { name: "Uzbekistan", code: "UZ" },
  704: { name: "Vietnam", code: "VN" },
};

export const isoName = (n: number): string =>
  ISO_COUNTRIES[n]?.name ?? `ISO ${n}`;

export const isoCode = (n: number): string =>
  ISO_COUNTRIES[n]?.code ?? `${n}`;

// Useful presets for the demo.
export const ALLOWED_PRESETS = {
  "EU + UK + US": [840, 826, 276, 250, 380, 528, 724, 752, 246, 372, 208, 578, 756],
  "US + UK only": [840, 826],
  "Sanctioned blocklist": [643, 364, 408, 760, 156],
};
