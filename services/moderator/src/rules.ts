import type { Category, Classifier, Finding } from "./types.ts";
interface Rule {
  id: string;
  category: Category;
  action: Finding["action"];
  pattern: RegExp;
}
/**
 * A few plain phrases in English and Chinese. They miss a lot and sometimes match harmless text,
 * so nothing here removes content by itself.
 */
const RULES: Rule[] = [
  {
    id: "contact-email",
    category: "contact_info",
    action: "limit",
    pattern: /[\w.+-]+@[\w-]+\.[a-z]{2,}/,
  },
  {
    id: "contact-link",
    category: "contact_info",
    action: "limit",
    pattern: /https?:\/\/|www\.[a-z0-9-]+\./,
  },
  {
    id: "contact-phone",
    category: "contact_info",
    action: "limit",
    pattern: /(?<![\d-])\+?\d(?:[ ().-]?\d){8,14}(?!\d)/,
  },
  {
    id: "contact-messenger",
    category: "contact_info",
    action: "limit",
    pattern: /\b(whatsapp|telegram|wechat|vx)\b|微信|加我v/,
  },
  {
    id: "scam-money",
    category: "scam",
    action: "review",
    pattern:
      /guaranteed (returns?|profit)|wire (me |the )?(money|deposit)|gift card codes?|稳赚不赔|刷单|先转账/,
  },
  {
    id: "riding-closed",
    category: "dangerous_riding",
    action: "review",
    pattern:
      /duck(ed|ing)? (under )?the ropes?|(ride|rode|riding|sneak|snuck) (in|into|on)?\s*(the )?closed (terrain|run|trail|area)|钻(过)?(绳|围栏)|(滑|进)(了)?封闭(雪道|区域)/,
  },
  {
    id: "self-harm",
    category: "self_harm",
    action: "review",
    pattern:
      /(kill|hurt) myself|end my life|want to die|suicid|不想活|自杀|自残|结束生命/,
  },
  {
    id: "harassment",
    category: "harassment",
    action: "review",
    pattern: /kill yourself|nobody wants you here|去死|滚出去/,
  },
  {
    id: "violence",
    category: "violence",
    action: "review",
    pattern: /i('ll| will) (hurt|beat) you|打死你|打断你/,
  },
];
const normal = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/\s+/g, " ");
export const localText: Classifier = {
  name: "local-text-rules",
  async check({ text }) {
    const value = normal(text);
    return RULES.filter((rule) => rule.pattern.test(value)).map(
      ({ category, action, id }) => ({ category, action, rule: id }),
    );
  },
};
/**
 * Stand-ins such as [test:hate] for categories that have no local rule. Tests use them, so that no
 * harmful wording is stored in this repository. They detect nothing real.
 */
export const placeholders: Classifier = {
  name: "test-placeholders",
  async check({ text }) {
    return [
      ...normal(text).matchAll(
        /\[test:(sexual|nonconsensual|child_safety|hate|violence|harassment)\]/g,
      ),
    ].map((m) => ({
      category: m[1] as Category,
      action: "review",
      rule: "placeholder",
    }));
  },
};
/** No local rule can judge a picture, so a person looks at every one. */
export const imagesNeedAPerson: Classifier = {
  name: "images-need-a-person",
  async check({ images }) {
    return images.length
      ? [
          {
            category: "unchecked_image",
            action: "review",
            rule: "no-image-classifier",
          },
        ]
      : [];
  },
};
export const localClassifiers = [localText, placeholders, imagesNeedAPerson];
