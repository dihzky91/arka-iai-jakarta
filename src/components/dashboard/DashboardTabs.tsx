"use client";

import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { MotionConfig, motion } from "framer-motion";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import {
  LayoutDashboard,
  BarChart3,
  GraduationCap,
  Mail,
  Users,
  Award,
  Banknote,
} from "lucide-react";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { canOpenDashboardTab, type DashboardTab } from "@/lib/dashboard-fetch-plan";

interface TabConfig {
  value: DashboardTab;
  label: string;
  icon: typeof LayoutDashboard;
}

const ALL_TABS: TabConfig[] = [
  { value: "ringkasan", label: "Ringkasan", icon: LayoutDashboard },
  {
    value: "persuratan",
    label: "Persuratan",
    icon: Mail,
  },
  {
    value: "kepegawaian",
    label: "Kepegawaian",
    icon: Users,
  },
  {
    value: "sertifikat",
    label: "Sertifikat",
    icon: Award,
  },
  {
    value: "keuangan",
    label: "Keuangan",
    icon: Banknote,
  },
  {
    value: "ujian",
    label: "Ujian",
    icon: GraduationCap,
  },
  {
    value: "analitik",
    label: "Analitik Persuratan",
    icon: BarChart3,
  },
];

interface DashboardTabsProps {
  activeTab: DashboardTab;
  ringkasan?: React.ReactNode;
  persuratan?: React.ReactNode;
  kepegawaian?: React.ReactNode;
  sertifikat?: React.ReactNode;
  keuangan?: React.ReactNode;
  ujian?: React.ReactNode;
  analitik?: React.ReactNode;
}

export function DashboardTabs({
  activeTab,
  ringkasan,
  persuratan,
  kepegawaian,
  sertifikat,
  keuangan,
  ujian,
  analitik,
}: DashboardTabsProps) {
  const { capabilities, isSuperAdmin } = useDashboard();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  const contentMap: Record<string, React.ReactNode> = {
    ringkasan,
    persuratan,
    kepegawaian,
    sertifikat,
    keuangan,
    ujian,
    analitik,
  };

  const visibleTabs = ALL_TABS.filter(tab => canOpenDashboardTab(tab.value, capabilities, isSuperAdmin));

  function onTabChange(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === "ringkasan") params.delete("tab"); else params.set("tab", value);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <MotionConfig reducedMotion="user">
    <Tabs
      value={activeTab}
      onValueChange={onTabChange}
      className="space-y-5 sm:space-y-6"
    >
      <TabsList
        className="no-scrollbar h-auto w-full justify-start sm:justify-start gap-1.5 overflow-x-auto overflow-y-hidden rounded-2xl bg-muted/60 p-1.5"
      >
        {visibleTabs.map((tab) => (
          <TabsTrigger
            key={tab.value}
            value={tab.value}
            className="flex-none gap-2 rounded-xl px-4 py-2.5 max-lg:min-h-[44px] pointer-coarse:min-h-[44px] text-sm font-normal text-muted-foreground transition-all hover:bg-primary/10 hover:text-primary-text data-[state=active]:bg-primary data-[state=active]:font-medium data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm"
          >
            <tab.icon className="h-4 w-4" />
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>

      {visibleTabs.map((tab) => (
        <TabsContent
          key={tab.value}
          value={tab.value}
          className="space-y-5 sm:space-y-6"
        >
          <motion.div
            key={tab.value}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="space-y-5 sm:space-y-6"
          >
            {contentMap[tab.value] ?? (tab.value === activeTab ? (
              <p className="rounded-2xl border border-border/60 bg-card p-4 text-sm text-muted-foreground">Tidak ada data yang tersedia sesuai akses Anda.</p>
            ) : null)}
          </motion.div>
        </TabsContent>
      ))}
    </Tabs>
    </MotionConfig>
  );
}
