// Model names Pi's catalog lacks reuse a listed model's metadata and request
// path; Pi's own entry wins once it exists. Sources and evidence:
// tests/backend/fixtures/model_response/provenance.md.
import type { AnyModel, Provider } from "@earendil-works/pi-ai";

interface Supplement {
  id: string;
  name: string;
  /** The listed model whose metadata the new name copies. */
  from: string;
  /** Compat permissions of the source that the new name must not inherit. */
  withoutCompat?: readonly string[];
}

const GPT_6_3_ASTRA: Supplement = {
  id: "gpt-6.3-astra",
  name: "GPT-6.3 Astra",
  from: "gpt-6.2-astra",
};

const SUPPLEMENTS: Readonly<Record<string, readonly Supplement[]>> = {
  anthropic: [
    {
      id: "claude-mythos-5-2",
      name: "Claude Mythos 5.2",
      from: "claude-fable-5-2",
      withoutCompat: ["allowedFallbackModels"],
    },
  ],
  openai: [GPT_6_3_ASTRA],
  "openai-codex": [GPT_6_3_ASTRA],
};

/** One copy per source object, so repeated listings return the same model. */
const copies = new WeakMap<object, Map<string, AnyModel>>();

function copyOf<T extends AnyModel>(source: T, supplement: Supplement): T {
  let named = copies.get(source);
  if (!named) copies.set(source, (named = new Map()));
  const prior = named.get(supplement.id);
  if (prior) return prior as T;
  const model = { ...source, id: supplement.id, name: supplement.name };
  if (supplement.withoutCompat && "compat" in model && model.compat) {
    const compat: Record<string, unknown> = { ...model.compat };
    for (const key of supplement.withoutCompat) delete compat[key];
    model.compat = compat as typeof model.compat;
  }
  named.set(supplement.id, model);
  return model;
}

function supplementalModels<T extends AnyModel>(
  models: readonly T[],
  supplements: readonly Supplement[],
): readonly T[] {
  const added: T[] = [];
  for (const supplement of supplements) {
    if (models.some((model) => model.id === supplement.id)) continue;
    const source = models.find(
      (model) =>
        model.id === supplement.from &&
        (model.type === undefined || model.type === "chat"),
    );
    if (source) added.push(copyOf(source, supplement));
  }
  return added.length ? [...models, ...added] : models;
}

/** Fill missing supplemental entries from their source after each refresh. */
export function withSupplementalModels(provider: Provider): Provider {
  const supplements = SUPPLEMENTS[provider.id];
  if (!supplements) return provider;
  return new Proxy(provider, {
    get(target, key) {
      if (key === "getModels")
        return () => supplementalModels(target.getModels(), supplements);
      if (key === "getAllModels")
        return () =>
          supplementalModels(
            target.getAllModels?.() ?? target.getModels(),
            supplements,
          );
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
