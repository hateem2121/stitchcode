import { useId, useState, type HTMLInputTypeAttribute } from "react";
import { Tabs } from "radix-ui";
import {
  Link as LinkIcon,
  Type as TypeIcon,
  Wifi,
  Contact,
  Mail,
  MessageSquare,
  Phone,
  ShieldCheck,
  WandSparkles,
  Dice5,
  Map,
  BookOpen,
  Globe,
  Tag,
  ChevronDown,
} from "lucide-react";
import type { QRType, FormState, ValidationField, ValidationResult } from "../lib/payloads";
import { QR_TYPE_META, buildGs1DigitalLink, normalizeGtin14 } from "../lib/payloads";
import { IndustrialCard, Seg, Tele, Tip, useToast } from "./ui";

const TYPE_ICONS: Record<QRType, typeof LinkIcon> = {
  url: LinkIcon,
  text: TypeIcon,
  wifi: Wifi,
  vcard: Contact,
  email: Mail,
  sms: MessageSquare,
  phone: Phone,
  gs1: Tag,
};

const BASE_ORDER: QRType[] = ["url", "text", "wifi", "vcard", "email", "sms", "phone"];
const PRO_ORDER: QRType[] = [...BASE_ORDER, "gs1"];

/* one-tap starters — friendly payloads a beginner can load instantly */
const IDEAS: Array<{
  icon: typeof WandSparkles;
  label: string;
  type: QRType;
  apply: (f: FormState) => FormState;
}> = [
  {
    icon: Globe,
    label: "Cool site",
    type: "url",
    apply: (f) => ({ ...f, url: "wikipedia.org/wiki/QR_code" }),
  },
  {
    icon: WandSparkles,
    label: "Joke",
    type: "text",
    apply: (f) => ({
      ...f,
      text: "Why did the QR code go to school? To get a little more scanned!",
    }),
  },
  {
    icon: Map,
    label: "Treasure clue",
    type: "text",
    apply: (f) => ({
      ...f,
      text: "X marks the spot! Look under the third bench in the playground.",
    }),
  },
  {
    icon: Contact,
    label: "My card",
    type: "vcard",
    apply: (f) => ({
      ...f,
      vcard: {
        ...f.vcard,
        firstName: "Ada",
        lastName: "Lovelace",
        org: "Code Club",
        title: "Chief Inventor",
        phone: "+44 20 7946 0000",
        email: "ada@codeclub.io",
        website: "",
      },
    }),
  },
  {
    icon: Wifi,
    label: "Home Wi-Fi",
    type: "wifi",
    apply: (f) => ({
      ...f,
      wifi: { ssid: "Home-Sweet-Home", password: "biscuit42", encryption: "WPA", hidden: false },
    }),
  },
  {
    icon: BookOpen,
    label: "Secret note",
    type: "text",
    apply: (f) => ({
      ...f,
      text: "Meet at the treehouse at 4 o'clock. Bring snacks. Tell no one!",
    }),
  },
];

const PRO_IDEA: (typeof IDEAS)[number] = {
  icon: Tag,
  label: "Garment hangtag",
  type: "gs1",
  apply: (f) => ({
    ...f,
    gs1: {
      domain: "id.example.com",
      gtin: "9506000134352",
      cpv: "AW26",
      lot: "LOT42",
      serial: "SN0001",
      expiry: "",
    },
  }),
};

const SURPRISES = [
  "The cake is a lie. Also: the treasure is buried where the shadow points at noon.",
  "If you can read this, you found the secret code. You get 10 house points!",
  "Riddle: I speak without a mouth and hear without ears. What am I? (An echo!)",
  "Congratulations! This QR code is 100% made of recycled pixels.",
  "Warning: scanning this code may cause sudden urges to build your own.",
  "Knock knock. Who's there? QR. QR who? QR you ready for a laugh yet?",
];

const EMPTY_VALIDATION: ValidationResult = { fields: {}, form: [], errors: [] };

export function ContentForms({
  type,
  setType,
  forms,
  patch,
  proMode = false,
  validation = EMPTY_VALIDATION,
}: {
  type: QRType;
  setType: (t: QRType) => void;
  forms: FormState;
  patch: (fn: (f: FormState) => FormState) => void;
  proMode?: boolean;
  validation?: ValidationResult;
}) {
  const toast = useToast();
  const wifiSecurityLabelId = useId();
  const vcardDetailsPanelId = useId();
  const [showVcardDetails, setShowVcardDetails] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<ValidationField, boolean>>>({});
  const order = proMode ? PRO_ORDER : BASE_ORDER;
  const ideas = proMode ? [...IDEAS, PRO_IDEA] : IDEAS;
  const gs1Check = type === "gs1" && forms.gs1.gtin.trim() ? normalizeGtin14(forms.gs1.gtin) : null;
  const gs1Preview = type === "gs1" ? buildGs1DigitalLink(forms.gs1) : "";
  const extraVcardFieldCount = [
    forms.vcard.workPhone,
    forms.vcard.street,
    forms.vcard.city,
    forms.vcard.region,
    forms.vcard.postalCode,
    forms.vcard.country,
    forms.vcard.note,
  ].filter((v) => v.trim().length > 0).length;

  const touch = (field: ValidationField) =>
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

  const fieldError = (field: ValidationField): string | undefined =>
    touched[field] ? validation.fields[field] : undefined;

  const visibleFieldErrorCount = (Object.keys(validation.fields) as ValidationField[]).filter(
    (field) => touched[field] && Boolean(validation.fields[field]),
  ).length;
  const hasVisibleErrors = visibleFieldErrorCount > 0 || validation.form.length > 0;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    patch((f) => ({ ...f, [key]: value }));

  const surprise = () => {
    const msg = SURPRISES[Math.floor(Math.random() * SURPRISES.length)];
    setTouched({});
    setType("text");
    patch((f) => ({ ...f, text: msg }));
    toast("success", "Surprise loaded — check your code!");
  };

  const loadIdea = (idea: (typeof IDEAS)[number]) => {
    setTouched({});
    setType(idea.type);
    patch((f) => idea.apply(f));
    toast("success", `${idea.label} loaded into the form`);
  };

  return (
    <IndustrialCard id="content" stripe="var(--t-accent2)">
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-[17px] font-black tracking-tight text-ink">
            01 · What it says
          </h2>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={surprise}
              className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-accent px-3 py-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm transition-transform hover:scale-[1.05] hover:rotate-[-2deg] active:scale-95"
            >
              <Dice5 size={13} /> Surprise me!
            </button>
            {hasVisibleErrors ? (
              <Tele tone="danger" className="max-sm:hidden">
                {visibleFieldErrorCount > 0
                  ? `${visibleFieldErrorCount} ${visibleFieldErrorCount === 1 ? "field needs" : "fields need"} fixing`
                  : "fix form errors"}
              </Tele>
            ) : (
              <Tele tone="ok" className="max-sm:hidden">
                <ShieldCheck size={11} /> checked as you type
              </Tele>
            )}
          </span>
        </div>

        <Tabs.Root value={type} onValueChange={(v) => setType(v as QRType)}>
          <Tabs.List
            className={`mb-5 grid grid-cols-4 gap-1.5 ${proMode ? "sm:grid-cols-8" : "sm:grid-cols-7"}`}
          >
            {order.map((t) => {
              const Ico = TYPE_ICONS[t];
              return (
                <Tabs.Trigger
                  key={t}
                  value={t}
                  className="group flex flex-col items-center gap-1 rounded-[10px] border-[1.5px] border-line bg-surface2/60 px-1 py-2 text-ink-muted transition-[color,background-color,border-color,box-shadow] data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-bg data-[state=active]:shadow-brutal-accent"
                >
                  <Ico size={15} />
                  <span className="text-micro font-extrabold uppercase tracking-[0.06em]">
                    {QR_TYPE_META[t].short}
                  </span>
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>

          {/* quick ideas — one tap to fill the form */}
          <div className="mb-5 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 flex items-center gap-1 font-mono text-micro font-bold uppercase tracking-[0.16em] text-ink-muted">
              <WandSparkles size={11} /> quick ideas
            </span>
            {ideas.map((idea) => {
              const Ico = idea.icon;
              return (
                <button
                  key={idea.label}
                  type="button"
                  onClick={() => loadIdea(idea)}
                  className="group inline-flex min-h-[28px] items-center gap-1.5 rounded-full border-[1.5px] border-line bg-surface px-2.5 py-1 text-[10.5px] font-extrabold text-ink-dim transition-[transform,color,background-color,border-color,box-shadow] hover:-translate-y-0.5 hover:border-ink hover:text-ink hover:shadow-brutal-sm active:translate-y-0 active:scale-95"
                >
                  <Ico size={12} className="text-accent2 transition-transform group-hover:scale-125" />
                  {idea.label}
                </button>
              );
            })}
          </div>

          <Tabs.Content value={type} className="space-y-3.5 focus-visible:outline-none">
            {type === "url" && (
              <>
                <TextInput
                  label="Your link"
                  type="url"
                  value={forms.url}
                  onChange={(v) => {
                    touch("url");
                    set("url", v);
                  }}
                  onBlur={() => touch("url")}
                  error={fieldError("url")}
                  placeholder="your-site.com"
                  tip="Don't worry about the https:// part — we add it for you."
                />
                {/^http:\/\//i.test(forms.url.trim()) && (
                  <Note tone="warn">Plain HTTP — most phones will flag this as insecure.</Note>
                )}
              </>
            )}

            {type === "text" && (
              <TextArea
                label="Your message"
                value={forms.text}
                onChange={(v) => {
                  touch("text");
                  set("text", v);
                }}
                onBlur={() => touch("text")}
                error={fieldError("text")}
                placeholder="Type anything you want people to read when they scan…"
                rows={4}
              />
            )}

            {type === "wifi" && (
              <>
                <TextInput
                  label="Network name (SSID)"
                  value={forms.wifi.ssid}
                  onChange={(v) => {
                    touch("wifi.ssid");
                    patch((f) => ({ ...f, wifi: { ...f.wifi, ssid: v } }));
                  }}
                  onBlur={() => touch("wifi.ssid")}
                  error={fieldError("wifi.ssid")}
                  placeholder="Studio-Guest"
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <span
                      id={wifiSecurityLabelId}
                      className="mb-1.5 block text-[12px] font-bold text-ink-dim"
                    >
                      Security
                    </span>
                    <Seg<"WPA" | "WEP" | "nopass">
                      aria-labelledby={wifiSecurityLabelId}
                      value={forms.wifi.encryption}
                      onChange={(v) => {
                        if (v !== "nopass") touch("wifi.password");
                        patch((f) => ({ ...f, wifi: { ...f.wifi, encryption: v } }));
                      }}
                      options={[
                        { value: "WPA", label: "WPA/WPA2" },
                        { value: "WEP", label: "WEP" },
                        { value: "nopass", label: "Open" },
                      ]}
                    />
                  </div>
                  <TextInput
                    label="Password"
                    value={forms.wifi.password}
                    onChange={(v) => {
                      touch("wifi.password");
                      patch((f) => ({ ...f, wifi: { ...f.wifi, password: v } }));
                    }}
                    onBlur={() => touch("wifi.password")}
                    error={fieldError("wifi.password")}
                    placeholder="••••••••"
                    disabled={forms.wifi.encryption === "nopass"}
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px] font-bold text-ink-dim">
                  <input
                    type="checkbox"
                    checked={forms.wifi.hidden}
                    onChange={(e) =>
                      patch((f) => ({ ...f, wifi: { ...f.wifi, hidden: e.target.checked } }))
                    }
                    className="h-6 w-6 accent-[var(--t-accent)]"
                  />
                  Hidden network (not broadcast)
                </label>
              </>
            )}

            {type === "vcard" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <TextInput
                    label="First name"
                    value={forms.vcard.firstName}
                    onChange={(v) => {
                      touch("vcard.firstName");
                      patch((f) => ({ ...f, vcard: { ...f.vcard, firstName: v } }));
                    }}
                    onBlur={() => touch("vcard.firstName")}
                    error={fieldError("vcard.firstName")}
                    placeholder="Ada"
                  />
                  <TextInput
                    label="Last name"
                    value={forms.vcard.lastName}
                    onChange={(v) => {
                      touch("vcard.firstName");
                      patch((f) => ({ ...f, vcard: { ...f.vcard, lastName: v } }));
                    }}
                    onBlur={() => touch("vcard.firstName")}
                    placeholder="Lovelace"
                  />
                </div>
                <TextInput
                  label="Organisation"
                  value={forms.vcard.org}
                  onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, org: v } }))}
                  placeholder="Analytical Engines Ltd"
                />
                <TextInput
                  label="Job title"
                  value={forms.vcard.title}
                  onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, title: v } }))}
                  placeholder="Chief Algorithm Officer"
                />
                <div className="grid grid-cols-2 gap-3">
                  <TextInput
                    label="Phone"
                    type="tel"
                    value={forms.vcard.phone}
                    onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, phone: v } }))}
                    placeholder="+44 20 7946 0000"
                  />
                  <TextInput
                    label="Email"
                    type="email"
                    value={forms.vcard.email}
                    onChange={(v) => {
                      touch("vcard.email");
                      patch((f) => ({ ...f, vcard: { ...f.vcard, email: v } }));
                    }}
                    onBlur={() => touch("vcard.email")}
                    error={fieldError("vcard.email")}
                    placeholder="ada@engines.co"
                  />
                </div>
                <TextInput
                  label="Website"
                  type="url"
                  value={forms.vcard.website}
                  onChange={(v) => {
                    touch("vcard.website");
                    patch((f) => ({ ...f, vcard: { ...f.vcard, website: v } }));
                  }}
                  onBlur={() => touch("vcard.website")}
                  error={fieldError("vcard.website")}
                  placeholder="https://engines.co"
                />
                <div className="pt-1">
                  <button
                    type="button"
                    aria-expanded={showVcardDetails}
                    aria-controls={vcardDetailsPanelId}
                    onClick={() => setShowVcardDetails((open) => !open)}
                    className="flex w-full items-center justify-between gap-2 rounded-full border-[1.5px] border-ink bg-surface px-4 py-2 text-left text-[13px] font-bold text-ink shadow-brutal-sm transition-[background-color,box-shadow] hover:bg-surface2/70 focus:shadow-brutal"
                  >
                    <span>More details (work phone, address, note)</span>
                    <span className="flex shrink-0 items-center gap-2">
                      {extraVcardFieldCount > 0 && (
                        <span className="rounded-full border border-line bg-surface2 px-2 py-0.5 font-mono text-[10.5px] font-bold text-ink-dim">
                          {extraVcardFieldCount} filled
                        </span>
                      )}
                      <ChevronDown
                        size={15}
                        aria-hidden="true"
                        className={`text-ink transition-transform duration-200 ${
                          showVcardDetails ? "rotate-180" : ""
                        }`}
                      />
                    </span>
                  </button>
                  {showVcardDetails && (
                    <div id={vcardDetailsPanelId} className="mt-3.5 space-y-3.5">
                      <TextInput
                        label="Work phone"
                        type="tel"
                        value={forms.vcard.workPhone}
                        onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, workPhone: v } }))}
                        placeholder="+44 20 7946 0199"
                      />
                      <TextInput
                        label="Street address"
                        value={forms.vcard.street}
                        onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, street: v } }))}
                        placeholder="10 St James's Square"
                      />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <TextInput
                          label="City"
                          value={forms.vcard.city}
                          onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, city: v } }))}
                          placeholder="London"
                        />
                        <TextInput
                          label="State / Region"
                          value={forms.vcard.region}
                          onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, region: v } }))}
                          placeholder="Greater London"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <TextInput
                          label="Postal code"
                          value={forms.vcard.postalCode}
                          onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, postalCode: v } }))}
                          placeholder="SW1Y 4LE"
                        />
                        <TextInput
                          label="Country"
                          value={forms.vcard.country}
                          onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, country: v } }))}
                          placeholder="United Kingdom"
                        />
                      </div>
                      <div>
                        <TextArea
                          label="Note"
                          value={forms.vcard.note}
                          onChange={(v) => patch((f) => ({ ...f, vcard: { ...f.vcard, note: v } }))}
                          placeholder="Speaker at Analytical Computing Summit"
                          rows={2}
                        />
                        <p className="mt-1.5 px-1 text-[11.5px] font-medium text-ink-muted">
                          Adding address and note details makes the QR code denser — keep them brief for small prints.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {type === "email" && (
              <>
                <TextInput
                  label="To"
                  type="email"
                  value={forms.email.to}
                  onChange={(v) => {
                    touch("email.to");
                    patch((f) => ({ ...f, email: { ...f.email, to: v } }));
                  }}
                  onBlur={() => touch("email.to")}
                  error={fieldError("email.to")}
                  placeholder="hello@studio.co"
                />
                <TextInput
                  label="Subject"
                  value={forms.email.subject}
                  onChange={(v) => patch((f) => ({ ...f, email: { ...f.email, subject: v } }))}
                  placeholder="Print quote request"
                />
                <TextArea
                  label="Body"
                  value={forms.email.body}
                  onChange={(v) => patch((f) => ({ ...f, email: { ...f.email, body: v } }))}
                  placeholder="Pre-filled message…"
                  rows={3}
                />
              </>
            )}

            {type === "sms" && (
              <>
                <TextInput
                  label="Phone number"
                  type="tel"
                  value={forms.sms.number}
                  onChange={(v) => {
                    touch("sms.number");
                    patch((f) => ({ ...f, sms: { ...f.sms, number: v } }));
                  }}
                  onBlur={() => touch("sms.number")}
                  error={fieldError("sms.number")}
                  placeholder="+44 7700 900123"
                />
                <TextArea
                  label="Message"
                  value={forms.sms.message}
                  onChange={(v) => patch((f) => ({ ...f, sms: { ...f.sms, message: v } }))}
                  placeholder="Hi! Here's the link we discussed…"
                  rows={3}
                />
              </>
            )}

            {type === "phone" && (
              <TextInput
                label="Phone number"
                type="tel"
                value={forms.phone}
                onChange={(v) => {
                  touch("phone");
                  set("phone", v);
                }}
                onBlur={() => touch("phone")}
                error={fieldError("phone")}
                placeholder="+44 7700 900123"
                tip="Use full international format for cross-border scans."
              />
            )}

            {type === "gs1" && proMode && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextInput
                    label="Resolver domain"
                    value={forms.gs1.domain}
                    onChange={(v) => {
                      touch("gs1.domain");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, domain: v } }));
                    }}
                    onBlur={() => touch("gs1.domain")}
                    error={fieldError("gs1.domain")}
                    placeholder="id.example.com"
                    tip="Your GS1 Digital Link resolver host (Sunrise 2027). We prepend https:// automatically."
                  />
                  <TextInput
                    label="GTIN (8, 12, 13, or 14 digits)"
                    value={forms.gs1.gtin}
                    onChange={(v) => {
                      touch("gs1.gtin");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, gtin: v } }));
                    }}
                    onBlur={() => touch("gs1.gtin")}
                    error={fieldError("gs1.gtin")}
                    placeholder="9506000134352"
                    tip="Zero-padded to 14 digits under AI (01) with live Mod-10 check-digit verification."
                  />
                </div>
                {gs1Check && !gs1Check.ok && !fieldError("gs1.gtin") && (
                  <Note tone="danger">{gs1Check.reason}</Note>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextInput
                    label="Batch / Lot (AI 10)"
                    value={forms.gs1.lot}
                    onChange={(v) => {
                      touch("gs1.lot");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, lot: v } }));
                    }}
                    onBlur={() => touch("gs1.lot")}
                    error={fieldError("gs1.lot")}
                    placeholder="LOT42"
                  />
                  <TextInput
                    label="Serial (AI 21)"
                    value={forms.gs1.serial}
                    onChange={(v) => {
                      touch("gs1.serial");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, serial: v } }));
                    }}
                    onBlur={() => touch("gs1.serial")}
                    error={fieldError("gs1.serial")}
                    placeholder="SN0001"
                  />
                  <TextInput
                    label="Variant (AI 22)"
                    value={forms.gs1.cpv}
                    onChange={(v) => {
                      touch("gs1.cpv");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, cpv: v } }));
                    }}
                    onBlur={() => touch("gs1.cpv")}
                    error={fieldError("gs1.cpv")}
                    placeholder="AW26"
                  />
                </div>
                <TextInput
                  label="Expiry date (AI 17 — optional)"
                  value={forms.gs1.expiry}
                  onChange={(v) => {
                    touch("gs1.expiry");
                    patch((f) => ({ ...f, gs1: { ...f.gs1, expiry: v } }));
                  }}
                  onBlur={() => touch("gs1.expiry")}
                  error={fieldError("gs1.expiry")}
                  placeholder="2027-12-31 or 271231"
                  tip="Formatted as YYMMDD in the ?17= query parameter."
                />
                {gs1Preview && (
                  <p className="truncate rounded-[10px] border border-line bg-surface2/60 px-3 py-2 font-mono text-[11px] font-bold text-ink-dim">
                    {gs1Preview}
                  </p>
                )}
              </>
            )}

            {validation.form.map((msg) => (
              <Note key={msg} tone="danger">
                {msg}
              </Note>
            ))}
          </Tabs.Content>
        </Tabs.Root>
      </div>
    </IndustrialCard>
  );
}

/* ------------------------- field atoms ---------------------------- */

function TextInput({
  label,
  type = "text",
  value,
  onChange,
  onBlur,
  error,
  placeholder,
  tip,
  disabled,
}: {
  label: string;
  type?: HTMLInputTypeAttribute;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error?: string;
  placeholder?: string;
  tip?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hasError = Boolean(error) && !disabled;
  return (
    <div className={disabled ? "opacity-45" : ""}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <label htmlFor={id} className="text-[12px] font-bold text-ink-dim">
          {label}
        </label>
        {tip && <Tip text={tip} label={label} />}
      </div>
      <input
        id={id}
        type={type}
        value={value}
        disabled={disabled}
        aria-invalid={hasError ? "true" : undefined}
        aria-describedby={hasError ? errorId : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        className={`w-full rounded-full border-[1.5px] bg-surface px-4 py-2 text-[13px] font-semibold text-ink placeholder:text-ink-muted/60 shadow-brutal-sm transition-shadow focus:shadow-brutal ${
          hasError
            ? "border-danger focus:ring-2 focus:ring-danger/25"
            : "border-ink"
        }`}
      />
      {hasError && (
        <p id={errorId} role="alert" className="mt-1.5 px-1 text-[11.5px] font-bold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function TextArea({
  label,
  value,
  onChange,
  onBlur,
  error,
  placeholder,
  rows = 4,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error?: string;
  placeholder?: string;
  rows?: number;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hasError = Boolean(error);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        aria-invalid={hasError ? "true" : undefined}
        aria-describedby={hasError ? errorId : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        rows={rows}
        className={`w-full resize-none rounded-[12px] border-[1.5px] bg-surface px-4 py-2.5 text-[13px] font-semibold leading-relaxed text-ink placeholder:text-ink-muted/60 shadow-brutal-sm transition-shadow focus:shadow-brutal ${
          hasError
            ? "border-danger focus:ring-2 focus:ring-danger/25"
            : "border-ink"
        }`}
      />
      {hasError && (
        <p id={errorId} role="alert" className="mt-1.5 px-1 text-[11.5px] font-bold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function Note({ children, tone }: { children: React.ReactNode; tone: "warn" | "danger" }) {
  return (
    <p
      role={tone === "danger" ? "alert" : "note"}
      className={`flex items-center gap-2 rounded-[10px] border px-3 py-2 text-[11.5px] font-bold ${
        tone === "warn" ? "border-warn/50 bg-warn/10 text-warn" : "border-danger/50 bg-danger/10 text-danger"
      }`}
    >
      {children}
    </p>
  );
}
