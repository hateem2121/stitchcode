import { useEffect, useId, useRef, useState } from "react";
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
  Copy,
  Check,
  Eye,
  EyeOff,
  Eraser,
} from "lucide-react";
import type { QRType, FormState, ValidationField, ValidationResult } from "../lib/payloads";
import {
  DEFAULT_FORMS,
  QR_TYPE_META,
  buildGs1DigitalLink,
  detectHomographUrl,
  getWifiPasswordWarning,
  suggestCleanGs1Domain,
  validateGs1Fields,
} from "../lib/payloads";
import { byteLength } from "../lib/qr";
import { IndustrialCard, Seg, Tele, TextArea, TextInput, useToast } from "./ui";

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

const PRO_IDEAS: Array<(typeof IDEAS)[number]> = [
  {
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
  },
  {
    icon: Globe,
    label: "Care & DPP page",
    type: "url",
    apply: (f) => ({ ...f, url: "id.example.com/care/tee-organic-cotton" }),
  },
  {
    icon: Contact,
    label: "Showroom badge",
    type: "vcard",
    apply: (f) => ({
      ...f,
      vcard: {
        ...f.vcard,
        firstName: "Amina",
        lastName: "Khan",
        org: "RUN Production",
        title: "Prepress Director",
        phone: "+44 20 7946 0000",
        email: "prepress@example.com",
        website: "https://example.com",
      },
    }),
  },
  {
    icon: Wifi,
    label: "Floor Wi-Fi",
    type: "wifi",
    apply: (f) => ({
      ...f,
      wifi: { ssid: "Factory-QC-5G", password: "press-room-26", encryption: "SAE", hidden: false },
    }),
  },
];

function detectEncodingMode(text: string): "Numeric" | "Alphanumeric" | "UTF-8 Byte" {
  if (!text) return "UTF-8 Byte";
  if (/^\d+$/.test(text)) return "Numeric";
  if (/^[0-9A-Z $%*+\-./:]+$/.test(text)) return "Alphanumeric";
  return "UTF-8 Byte";
}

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
  const wifiPassId = useId();
  const [touched, setTouched] = useState<Partial<Record<ValidationField, boolean>>>({});
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [copiedUri, setCopiedUri] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const order = proMode ? PRO_ORDER : BASE_ORDER;
  const ideas = proMode ? PRO_IDEAS : IDEAS;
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

  const fieldError = (field: ValidationField): string | undefined => {
    if (touched[field] && validation.fields[field]) return validation.fields[field];
    // Highlight active URL/Text inputs immediately when over QR capacity so red border matches Step 03
    if (validation.form.length > 0 && ((type === "url" && field === "url") || (type === "text" && field === "text"))) {
      return validation.form[0];
    }
    return undefined;
  };

  const visibleFieldErrorCount = (Object.keys(validation.fields) as ValidationField[]).filter(
    (field) => touched[field] && Boolean(validation.fields[field]),
  ).length;
  const totalErrorCount = validation.errors.length;
  const hasVisibleErrors = visibleFieldErrorCount > 0 || validation.form.length > 0;
  const homographInfo = type === "url" ? detectHomographUrl(forms.url) : null;
  const wifiPasswordWarning = type === "wifi" ? getWifiPasswordWarning(forms.wifi) : null;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    patch((f) => ({ ...f, [key]: value }));

  const hasClearableContent = (() => {
    switch (type) {
      case "url":
        return forms.url.trim().length > 0;
      case "text":
        return forms.text.trim().length > 0;
      case "wifi":
        return Boolean(forms.wifi.ssid.trim() || forms.wifi.password.trim());
      case "vcard":
        return Object.values(forms.vcard).some((v) => v.trim().length > 0);
      case "email":
        return Boolean(forms.email.to.trim() || forms.email.subject.trim() || forms.email.body.trim());
      case "sms":
        return Boolean(forms.sms.number.trim() || forms.sms.message.trim());
      case "phone":
        return forms.phone.trim().length > 0;
      case "gs1":
        return Boolean(forms.gs1.gtin.trim() || forms.gs1.lot.trim() || forms.gs1.serial.trim() || forms.gs1.cpv.trim() || forms.gs1.expiry.trim());
    }
  })();

  const clearCurrentFields = () => {
    const prevForms = forms;
    setTouched({});
    patch((f) => {
      switch (type) {
        case "url":
          return { ...f, url: "" };
        case "text":
          return { ...f, text: "" };
        case "wifi":
          return { ...f, wifi: { ...DEFAULT_FORMS.wifi } };
        case "vcard":
          return { ...f, vcard: { ...DEFAULT_FORMS.vcard } };
        case "email":
          return { ...f, email: { ...DEFAULT_FORMS.email } };
        case "sms":
          return { ...f, sms: { ...DEFAULT_FORMS.sms } };
        case "phone":
          return { ...f, phone: "" };
        case "gs1":
          return { ...f, gs1: { ...DEFAULT_FORMS.gs1 } };
      }
    });
    toast("info", "Fields cleared", {
      label: "Undo",
      onClick: () => patch(() => prevForms),
    });
  };

  const surprise = () => {
    const prevType = type;
    const prevForms = forms;
    const msg = SURPRISES[Math.floor(Math.random() * SURPRISES.length)];
    setTouched({});
    setType("text");
    patch((f) => ({ ...f, text: msg }));
    toast("success", "Surprise loaded — check your code!", {
      label: "Undo",
      onClick: () => {
        setType(prevType);
        patch(() => prevForms);
      },
    });
  };

  const loadIdea = (idea: (typeof IDEAS)[number]) => {
    const prevType = type;
    const prevForms = forms;
    setTouched({});
    setType(idea.type);
    patch((f) => idea.apply(f));
    toast("success", `${idea.label} loaded into the form`, {
      label: "Undo",
      onClick: () => {
        setType(prevType);
        patch(() => prevForms);
      },
    });
  };

  const hasAnyError = validation.errors.length > 0;

  return (
    <IndustrialCard id="content" stripe="var(--t-accent2)">
      <div className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-[17px] font-black tracking-tight text-ink">
            01 · What it says
          </h2>
          <span className="flex flex-wrap items-center gap-2">
            {hasClearableContent && (
              <button
                type="button"
                onClick={clearCurrentFields}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-bold text-ink-dim transition-colors hover:border-ink hover:text-ink lg:min-h-[30px] lg:text-[11px]"
              >
                <Eraser size={13} aria-hidden="true" /> Clear fields
              </button>
            )}
            {!proMode && (
              <button
                type="button"
                onClick={surprise}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-line bg-surface px-3.5 py-1 text-[11.5px] font-extrabold uppercase tracking-[0.05em] text-ink-dim transition-colors hover:border-ink hover:text-ink lg:min-h-[30px] lg:text-[11px]"
              >
                <Dice5 size={14} aria-hidden="true" /> Surprise me!
              </button>
            )}
            {hasVisibleErrors ? (
              <Tele tone="danger" className="max-sm:hidden">
                {totalErrorCount > 0
                  ? `${totalErrorCount} ${totalErrorCount === 1 ? "field needs" : "fields need"} fixing`
                  : "fix form errors"}
              </Tele>
            ) : hasAnyError ? (
              <Tele tone="neutral" className="max-sm:hidden">
                fill in details
              </Tele>
            ) : (
              <Tele tone="ok" className="max-sm:hidden">
                <ShieldCheck size={12} aria-hidden="true" /> checked as you type
              </Tele>
            )}
          </span>
        </div>

        <Tabs.Root value={type} onValueChange={(v) => setType(v as QRType)}>
          <Tabs.List
            aria-label="QR code content type"
            className={`mb-4 grid grid-cols-4 gap-1.5 ${proMode ? "sm:grid-cols-8" : "sm:grid-cols-7"}`}
          >
            {order.map((t) => {
              const Ico = TYPE_ICONS[t];
              return (
                <Tabs.Trigger
                  key={t}
                  value={t}
                  className="group flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[10px] border-[1.5px] border-line bg-surface2/60 px-1 py-2 text-ink-muted transition-[color,background-color,border-color,box-shadow] data-[state=active]:border-ink data-[state=active]:bg-active-bg data-[state=active]:text-active-ink data-[state=active]:shadow-brutal-accent"
                >
                  <Ico size={15} aria-hidden="true" />
                  <span className="text-micro font-extrabold uppercase tracking-[0.06em]">
                    {QR_TYPE_META[t].short}
                  </span>
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>

          {/* quick ideas — filtered by Studio vs Print Pro */}
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 flex items-center gap-1 font-mono text-micro font-bold uppercase tracking-[0.16em] text-ink-muted">
              <WandSparkles size={11} aria-hidden="true" /> {proMode ? "starters" : "quick ideas"}
            </span>
            {ideas.map((idea) => {
              const Ico = idea.icon;
              return (
                <button
                  key={idea.label}
                  type="button"
                  onClick={() => loadIdea(idea)}
                  className="group inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-line bg-surface px-3 py-1.5 text-[12px] font-extrabold text-ink-dim transition-[transform,color,background-color,border-color,box-shadow] hover:-translate-y-0.5 hover:border-ink hover:text-ink hover:shadow-brutal-sm active:translate-y-0 active:scale-95 lg:min-h-[30px] lg:px-2.5 lg:py-1 lg:text-[11.5px]"
                >
                  <Ico size={12} aria-hidden="true" className="text-accent2 transition-transform group-hover:scale-115" />
                  {idea.label}
                </button>
              );
            })}
          </div>

          <Tabs.Content value={type} className="space-y-3.5 focus-visible:outline-hidden">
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
                {homographInfo && (
                  <Note tone="warn">
                    Lookalike letters detected ({homographInfo.asciiHost}) — double-check this website address before sharing.
                  </Note>
                )}
              </>
            )}

            {type === "text" && (
              <>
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
                <div className="flex items-center justify-between px-1 font-mono text-[10.5px] font-bold text-ink-muted">
                  <span>Mode: {detectEncodingMode(forms.text)}</span>
                  <span>{byteLength(forms.text)} bytes</span>
                </div>
              </>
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
                    <Seg<"WPA" | "SAE" | "WEP" | "nopass">
                      aria-labelledby={wifiSecurityLabelId}
                      value={forms.wifi.encryption}
                      onChange={(v) => {
                        if (v !== "nopass") touch("wifi.password");
                        patch((f) => ({
                          ...f,
                          wifi: {
                            ...f.wifi,
                            encryption: v,
                            password: v === "nopass" ? "" : f.wifi.password,
                          },
                        }));
                      }}
                      options={[
                        { value: "WPA", label: "WPA2" },
                        { value: "SAE", label: "WPA3" },
                        { value: "WEP", label: "WEP" },
                        { value: "nopass", label: "Open" },
                      ]}
                    />
                  </div>
                  <div className={forms.wifi.encryption === "nopass" ? "opacity-45" : ""}>
                    <label htmlFor={wifiPassId} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                      Password
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id={wifiPassId}
                        name={wifiPassId}
                        type={showWifiPass ? "text" : "password"}
                        value={forms.wifi.password}
                        disabled={forms.wifi.encryption === "nopass"}
                        aria-invalid={
                          forms.wifi.encryption !== "nopass" && fieldError("wifi.password")
                            ? "true"
                            : undefined
                        }
                        aria-describedby={
                          forms.wifi.encryption !== "nopass" && fieldError("wifi.password")
                            ? `${wifiPassId}-error`
                            : undefined
                        }
                        onChange={(e) => {
                          touch("wifi.password");
                          patch((f) => ({ ...f, wifi: { ...f.wifi, password: e.target.value } }));
                        }}
                        onBlur={() => touch("wifi.password")}
                        placeholder="Enter Wi-Fi password"
                        autoComplete="off"
                        dir="auto"
                        className={`min-h-[44px] w-full rounded-full border-[1.5px] bg-surface py-2 pl-4 pr-11 text-[13px] font-semibold text-ink placeholder:text-ink-muted shadow-brutal-sm transition-shadow focus:shadow-brutal lg:min-h-[40px] ${
                          forms.wifi.encryption !== "nopass" && (fieldError("wifi.password") || (touched["wifi.ssid"] && validation.fields["wifi.password"]))
                            ? "border-danger focus:ring-2 focus:ring-danger/25"
                            : "border-ink"
                        }`}
                      />
                      <button
                        type="button"
                        disabled={forms.wifi.encryption === "nopass"}
                        aria-label={showWifiPass ? "Hide Wi-Fi password" : "Show Wi-Fi password"}
                        aria-pressed={showWifiPass}
                        onClick={() => setShowWifiPass((s) => !s)}
                        className="absolute right-1 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:text-ink disabled:cursor-not-allowed lg:h-8 lg:w-8"
                      >
                        {showWifiPass ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                      </button>
                    </div>
                    {forms.wifi.encryption !== "nopass" && (fieldError("wifi.password") || (touched["wifi.ssid"] && validation.fields["wifi.password"])) && (
                      <p id={`${wifiPassId}-error`} role="alert" className="mt-1.5 px-1 text-[12px] font-bold text-danger">
                        {fieldError("wifi.password") ?? validation.fields["wifi.password"]}
                      </p>
                    )}
                    {wifiPasswordWarning && (
                      <p role="note" className="mt-1.5 px-1 text-[12px] font-bold text-warn">
                        {wifiPasswordWarning}
                      </p>
                    )}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px] font-bold text-ink-dim">
                  <input
                    type="checkbox"
                    checked={forms.wifi.hidden}
                    onChange={(e) =>
                      patch((f) => ({ ...f, wifi: { ...f.wifi, hidden: e.target.checked } }))
                    }
                    className="h-6 w-6 accent-accent"
                  />
                  Hidden network (not broadcast)
                </label>
              </>
            )}

            {type === "vcard" && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          </Tabs.Content>
        </Tabs.Root>
      </div>
    </IndustrialCard>
  );
}

/* ------------------------- field atoms ---------------------------- */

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
