import { appSettings, type SettingsStore, useSettings } from "../settings/settings.js";

function SettingToggle({
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
}): React.JSX.Element {
  return (
    <label className="flex items-start gap-2 rounded-lg border border-night-700 bg-night-800/60 p-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-5 w-5 accent-lantern-400"
      />
      <span>
        <span className="block font-medium text-parchment-50">{label}</span>
        <span className="block text-xs text-slate-300">{description}</span>
      </span>
    </label>
  );
}

/** Settings toggles stored in localStorage and applied immediately (C9 section 7). */
export function SettingsSection({
  store = appSettings,
}: {
  readonly store?: SettingsStore;
}): React.JSX.Element {
  const settings = useSettings(store);
  return (
    <section aria-labelledby="help-settings" className="space-y-2">
      <h3 id="help-settings" className="font-semibold text-parchment-50">
        Settings
      </h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <SettingToggle
          label="Mute audio"
          description="Silence synthesized sound effects."
          checked={settings.muted}
          onChange={(checked) => store.set({ muted: checked })}
        />
        <SettingToggle
          label="Reduced motion"
          description="No camera shake or heavy particles."
          checked={settings.reducedMotion}
          onChange={(checked) => store.set({ reducedMotion: checked })}
        />
        <SettingToggle
          label="Show damage numbers"
          description="Floating combat damage values."
          checked={settings.showDamageNumbers && !settings.reducedMotion}
          disabled={settings.reducedMotion}
          onChange={(checked) => store.set({ showDamageNumbers: checked })}
        />
        <SettingToggle
          label="Show control hints"
          description="Room control reminders and first-room legend."
          checked={settings.showControlHints}
          onChange={(checked) => store.set({ showControlHints: checked })}
        />
      </div>
    </section>
  );
}
