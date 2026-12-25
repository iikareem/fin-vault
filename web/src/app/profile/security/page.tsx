"use client";

import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { WidgetTokenCard } from "@/components/WidgetTokenCard";
import { useI18n } from "@/components/I18nProvider";
import {
  SettingsCard,
  SettingsPage,
} from "@/components/settings/SettingsChrome";

export default function SecuritySettingsPage() {
  const { t } = useI18n();
  return (
    <SettingsPage title={t("securitySection")} hint={t("securitySectionHint")}>
      <SettingsCard>
        <ChangePasswordForm />
      </SettingsCard>
      <SettingsCard>
        <WidgetTokenCard />
      </SettingsCard>
    </SettingsPage>
  );
}
