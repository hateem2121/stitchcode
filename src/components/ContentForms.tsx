import { useEffect, useId, useRef, useState, type HTMLInputTypeAttribute, type KeyboardEvent } from "react";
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
  Copy,
  Check,
} from "lucide-react";
import type { QRType, FormState, ValidationField, ValidationResult } from "../lib/payloads";
import {
  QR_TYPE_META,
  buildGs1DigitalLink,
  suggestCleanGs1Domain,
  validateGs1Fields,
} from "../lib/payloads";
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
  const tabsId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [touched, setTouched] = useState<Partial<Record<ValidationField, boolean>>>({});
  const [copiedUri, setCopiedUri] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const order = proMode ? PRO_ORDER : BASE_ORDER;
  const ideas = proMode ? [...IDEAS, PRO_IDEA] : IDEAS;
  const gs1Errors = type === "gs1" ? validateGs1Fields(forms.gs1) : null;
  const gs1GtinError = forms.gs1.gtin.trim() ? gs1Errors?.["gs1.gtin"] : undefined;
  const gs1DomainSuggestion = type === "gs1" ? suggestCleanGs1Domain(forms.gs1.domain) : null;
  const gs1HasError = gs1Errors !== null && Object.keys(gs1Errors).length > 0;
  const gs1Preview = type === "gs1" && !gs1HasError ? buildGs1DigitalLink(forms.gs1) : "";
  const isGs1Copied = copiedUri !== null && copiedUri === gs1Preview;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copyGs1Link = async () => {
    if (!gs1Preview) return;
    try {
      await navigator.clipboard.writeText(gs1Preview);
      setCopiedUri(gs1Preview);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedUri(null);
        copyTimerRef.current = null;
      }, 2000);
      toast("success", "Product link copied to clipboard");
    } catch {
      toast("error", "Couldn't copy link — copy it from the box instead");
    }
  };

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

  /* WAI-ARIA tabs pattern: roving focus + arrow/Home/End navigation */
  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = order.indexOf(type);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % order.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + order.length) % order.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = order.length - 1;
    if (next >= 0) {
      e.preventDefault();
      setType(order[next]);
      tabRefs.current[next]?.focus();
    }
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

        <div>
          <div
            role="tablist"
            aria-label="QR code type"
            aria-orientation="horizontal"
            onKeyDown={onTabKeyDown}
            className={`mb-5 grid grid-cols-4 gap-1.5 ${proMode ? "sm:grid-cols-8" : "sm:grid-cols-7"}`}
          >
            {order.map((t, i) => {
              const Ico = TYPE_ICONS[t];
              const active = t === type;
              return (
                <button
                  key={t}
                  ref={(el) => {
                    tabRefs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${tabsId}-tab-${t}`}
                  aria-selected={active}
                  aria-controls={`${tabsId}-panel-${t}`}
                  tabIndex={active ? 0 : -1}
                  data-state={active ? "active" : "inactive"}
                  onClick={() => setType(t)}
                  className="group flex cursor-pointer flex-col items-center gap-1 rounded-[10px] border-[1.5px] border-line bg-surface2/60 px-1 py-2 text-ink-muted transition-[color,background-color,border-color,box-shadow] data-[state=active]:border-ink data-[state=active]:bg-ink data-[state=active]:text-bg data-[state=active]:shadow-brutal-accent"
                >
                  <Ico size={15} />
                  <span className="text-micro font-extrabold uppercase tracking-[0.06em]">
                    {QR_TYPE_META[t].short}
                  </span>
                </button>
              );
            })}
          </div>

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

          <div
            role="tabpanel"
            id={`${tabsId}-panel-${type}`}
            aria-labelledby={`${tabsId}-tab-${type}`}
            tabIndex={0}
            className="space-y-3.5 focus-visible:outline-hidden"
          >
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
                <p className="text-[12.5px] font-medium text-ink-dim">
                  Create a retail product link that works with both store scanners and smartphone cameras.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextInput
                    label="Brand website domain"
                    required
                    value={forms.gs1.domain}
                    onChange={(v) => {
                      touch("gs1.domain");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, domain: v } }));
                    }}
                    onBlur={() => touch("gs1.domain")}
                    error={fieldError("gs1.domain")}
                    errorAction={
                      gs1DomainSuggestion
                        ? {
                            label: `Use ${gs1DomainSuggestion}`,
                            onClick: () => {
                              touch("gs1.domain");
                              patch((f) => ({ ...f, gs1: { ...f.gs1, domain: gs1DomainSuggestion } }));
                            },
                          }
                        : undefined
                    }
                    placeholder="id.example.com"
                    tip="Your brand's GS1 Digital Link resolver domain. We add https:// automatically."
                  />
                  <TextInput
                    label="Product barcode number (GTIN)"
                    required
                    value={forms.gs1.gtin}
                    onChange={(v) => {
                      touch("gs1.gtin");
                      patch((f) => ({ ...f, gs1: { ...f.gs1, gtin: v } }));
                    }}
                    onBlur={() => touch("gs1.gtin")}
                    error={fieldError("gs1.gtin")}
                    placeholder="9506000134352"
                    tip="8, 12, 13, or 14-digit Global Trade Item Number (AI 01). We check the last digit automatically."
                  />
                </div>
                {gs1GtinError && !fieldError("gs1.gtin") && (
                  <Note tone="danger">{gs1GtinError}</Note>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextInput
                    label="Batch or lot number"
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
                    label="Serial number"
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
                    label="Product variant"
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
                  label="Expiry date (optional)"
                  value={forms.gs1.expiry}
                  onChange={(v) => {
                    touch("gs1.expiry");
                    patch((f) => ({ ...f, gs1: { ...f.gs1, expiry: v } }));
                  }}
                  onBlur={() => touch("gs1.expiry")}
                  error={fieldError("gs1.expiry")}
                  placeholder="2027-12-31 or 271231"
                  tip="Optional product expiration date encoded as YYMMDD in the link query (GS1 AI 17)."
                  helper="Use a valid calendar date (YYYY-MM-DD or YYMMDD)."
                />
                {gs1Preview && (
                  <div className="flex flex-col gap-2.5 rounded-[10px] border border-line bg-surface2/60 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <code className="min-w-0 flex-1 break-all font-mono text-[11.5px] font-bold leading-relaxed text-ink-dim">
                      {gs1Preview}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyGs1Link()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-full border-[1.5px] border-ink bg-ink px-3.5 py-1.5 text-[11px] font-extrabold text-bg transition-colors hover:bg-ink/90 active:scale-95 sm:self-center"
                    >
                      {isGs1Copied ? <Check size={12} /> : <Copy size={12} />}
                      {isGs1Copied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                )}
              </>
            )}

            {validation.form.map((msg) => (
              <Note key={msg} tone="danger">
                {msg}
              </Note>
            ))}
          </div>
        </div>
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
  errorAction,
  placeholder,
  tip,
  helper,
  required,
  disabled,
}: {
  label: string;
  type?: HTMLInputTypeAttribute;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error?: string;
  errorAction?: { label: string; onClick: () => void };
  placeholder?: string;
  tip?: string;
  helper?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const helperId = `${id}-helper`;
  const hasError = Boolean(error) && !disabled;
  const describedBy = hasError ? errorId : helper ? helperId : undefined;
  return (
    <div className={disabled ? "opacity-45" : ""}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <label htmlFor={id} className="text-[12px] font-bold text-ink-dim">
          {label}
          {required && (
            <span aria-hidden="true" className="text-danger">
              {" "}
              *
            </span>
          )}
        </label>
        {tip && <Tip text={tip} label={label} />}
      </div>
      <input
        id={id}
        type={type}
        value={value}
        disabled={disabled}
        aria-required={required || undefined}
        aria-invalid={hasError ? "true" : undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        className={`w-full rounded-full border-[1.5px] bg-surface px-4 py-2 text-[13px] font-semibold text-ink placeholder:text-ink-muted/60 shadow-brutal-sm transition-shadow focus:shadow-brutal ${
          hasError
            ? "border-danger focus:ring-2 focus:ring-danger/25"
            : "border-ink"
        }`}
      />
      {hasError ? (
        errorAction ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
            <p id={errorId} role="alert" className="text-[11.5px] font-bold leading-snug text-danger">
              {error}
            </p>
            <button
              type="button"
              onClick={errorAction.onClick}
              className="inline-flex max-w-full cursor-pointer items-center rounded-full border-[1.5px] border-ink bg-ink px-2.5 py-1 text-left font-mono text-[10.5px] font-bold break-all text-bg shadow-brutal-sm transition-colors hover:bg-ink/90 active:scale-95"
            >
              {errorAction.label}
            </button>
          </div>
        ) : (
          <p id={errorId} role="alert" className="mt-1.5 px-1 text-[11.5px] font-bold text-danger">
            {error}
          </p>
        )
      ) : (
        helper && (
          <p id={helperId} className="mt-1.5 px-1 text-[11.5px] font-medium text-ink-muted">
            {helper}
          </p>
        )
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
