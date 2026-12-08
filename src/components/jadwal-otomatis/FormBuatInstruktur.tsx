"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Circle,
  GraduationCap,
  Landmark,
  Mail,
  Phone,
  Plus,
  Trash2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createInstructor } from "@/server/actions/jadwal-otomatis/instructors";

const expertiseLevelOptions = [
  { value: "basic", label: "Basic" },
  { value: "middle", label: "Middle" },
  { value: "senior", label: "Senior" },
] as const;

const rateSchema = z.object({
  programId: z.string().min(1, "Program wajib dipilih"),
  materiBlock: z.string().trim().min(1, "Blok materi wajib dipilih").max(100),
  mode: z.enum(["online", "offline"]),
  rateAmount: z.string(),
});

const bankAccountSchema = z
  .object({
    bankName: z.string().trim().max(150),
    accountNumber: z.string().trim().max(50),
    accountHolder: z.string().trim().max(200),
    isPrimary: z.boolean(),
    notes: z.string().trim().max(500),
  })
  .superRefine((value, ctx) => {
    const filled = [
      value.bankName,
      value.accountNumber,
      value.accountHolder,
    ].filter((item) => item.trim().length > 0).length;
    if (filled > 0 && filled < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Lengkapi nama bank, nomor rekening, dan pemilik rekening, atau kosongkan semuanya.",
        path: ["bankName"],
      });
    }
  });

const expertiseSchema = z.object({
  programId: z.string().min(1, "Program wajib dipilih"),
  materiBlock: z.string().trim().min(1, "Blok materi wajib dipilih").max(100),
  level: z.enum(["basic", "middle", "senior"]),
});

const schema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(200),
  email: z.string().email("Email tidak valid").optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  teachingModePreference: z.enum(["both", "online", "offline"]),
  isActive: z.boolean(),
  expertise: z
    .array(expertiseSchema)
    .min(1, "Minimal satu keahlian wajib diisi")
    .superRefine((rows, ctx) => {
      const seen = new Set<string>();
      rows.forEach((row, index) => {
        if (!row.programId || !row.materiBlock) return;
        const key = `${row.programId}::${row.materiBlock.trim().toLowerCase()}`;
        if (seen.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Keahlian ini sudah dipilih.",
            path: [index, "materiBlock"],
          });
        } else {
          seen.add(key);
        }
      });
    }),
  rates: z
    .array(rateSchema)

    .superRefine((rows, ctx) => {
      const seen = new Set<string>();
      rows.forEach((row, index) => {
        if (!row.programId || !row.materiBlock) return;
        const key = `${row.programId}::${row.materiBlock.trim().toLowerCase()}::${row.mode}`;
        if (seen.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Kombinasi program, blok, dan mode sudah ada.",
            path: [index, "materiBlock"],
          });
        } else {
          seen.add(key);
        }
      });
    }),
  bankAccount: bankAccountSchema,
});

type FormValues = z.infer<typeof schema>;

type ProgramOption = {
  id: string;
  name: string;
};

type ProgramBlockOption = {
  programId: string;
  materiBlock: string;
};

interface FormBuatInstrukturProps {
  programs: ProgramOption[];
  programBlocks: ProgramBlockOption[];
}

const EMPTY_RATE = {
  programId: "",
  materiBlock: "",
  mode: "offline" as const,
  rateAmount: "",
};

export function FormBuatInstruktur({
  programs,
  programBlocks,
}: FormBuatInstrukturProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      teachingModePreference: "both",
      isActive: true,
      expertise: [{ programId: "", materiBlock: "", level: "middle" }],
      rates: [],
      bankAccount: {
        bankName: "",
        accountNumber: "",
        accountHolder: "",
        isPrimary: false,
        notes: "",
      },
    },
  });

  const expertiseFieldArray = useFieldArray({
    control: form.control,
    name: "expertise",
  });
  const ratesFieldArray = useFieldArray({
    control: form.control,
    name: "rates",
  });

  function onSubmit(values: FormValues) {
    const bankAccount = values.bankAccount;
    const hasBankData = [bankAccount.bankName, bankAccount.accountNumber, bankAccount.accountHolder]
      .every((item) => item.trim().length > 0);

    start(async () => {
      const result = await createInstructor({
        name: values.name,
        email: values.email,
        phone: values.phone,
        teachingModePreference: values.teachingModePreference,
        isActive: values.isActive,
        expertise: values.expertise,
        rates: values.rates
          .map((rate) => ({
            ...rate,
            rateAmount: Number(rate.rateAmount) || 0,
          }))
          .filter(
            (rate) =>
              rate.programId && rate.materiBlock && rate.rateAmount > 0,
          ),
        bankAccount: hasBankData ? bankAccount : undefined,
      });
      if (!result.ok) {
        toast.error("Gagal menyimpan instruktur.");
        return;
      }

      toast.success("Instruktur ditambahkan.");
      router.push("/jadwal-otomatis/instruktur");
    });
  }

  const watchedName = form.watch("name");
  const watchedEmail = form.watch("email");
  const watchedPhone = form.watch("phone");
  const watchedIsActive = form.watch("isActive");
  const watchedExpertise = form.watch("expertise");
  const watchedRates = form.watch("rates");
  const watchedBank = form.watch("bankAccount");

  const validExpertiseCount = watchedExpertise.filter(
    (item) => item.programId && item.materiBlock,
  ).length;
  const validRatesCount = watchedRates.filter(
    (item) => item.programId && item.materiBlock && Number(item.rateAmount) > 0,
  ).length;
  const bankFilledCount = [
    watchedBank.bankName,
    watchedBank.accountNumber,
    watchedBank.accountHolder,
  ].filter((item) => item.trim().length > 0).length;

  const isProfileReady = watchedName.trim().length >= 2;
  const isExpertiseReady = validExpertiseCount > 0;
  const isBankPartial = bankFilledCount > 0 && bankFilledCount < 3;
  const isBankComplete = bankFilledCount === 3;

  const initials =
    watchedName
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "IN";

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="grid gap-6 xl:grid-cols-12 items-start"
      >
        {/* Kolom Kiri: Form Utama */}
        <div className="xl:col-span-8 space-y-6">
          {/* Card 1: Profil */}
          <Card className="rounded-[24px]">
            <CardHeader className="pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <User className="h-5 w-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base">Profil Instruktur</CardTitle>
                    <CardDescription>
                      Informasi identitas dan kontak dasar instruktur.
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="outline">Wajib</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nama Lengkap</FormLabel>
                    <FormControl>
                      <Input placeholder="Contoh: Dr. Budi Santoso, CA" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Email{" "}
                        <span className="text-muted-foreground font-normal">
                          (opsional)
                        </span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="email@example.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Telepon{" "}
                        <span className="text-muted-foreground font-normal">
                          (opsional)
                        </span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="08xxxxxxxxxx" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="teachingModePreference"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel>Preferensi Mengajar</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="w-full bg-background">
                            <SelectValue placeholder="Pilih preferensi mengajar" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="both">Online &amp; Tatap Muka</SelectItem>
                          <SelectItem value="online">Online Saja</SelectItem>
                          <SelectItem value="offline">Tatap Muka Saja</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Keahlian */}
          <Card className="rounded-[24px]">
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <GraduationCap className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-base">Keahlian Mengajar</CardTitle>
                      <Badge variant="outline">Wajib</Badge>
                    </div>
                    <CardDescription>
                      Minimal satu keahlian untuk rekomendasi alokasi jadwal otomatis.
                    </CardDescription>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    expertiseFieldArray.append({
                      programId: "",
                      materiBlock: "",
                      level: "middle",
                    })
                  }
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Tambah Keahlian
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {expertiseFieldArray.fields.map((row, index) => {
                const selectedProgramId = form.watch(
                  `expertise.${index}.programId`,
                );
                const blockOptions = programBlocks.filter(
                  (block) => block.programId === selectedProgramId,
                );

                return (
                  <div
                    key={row.id}
                    className="rounded-2xl border border-border/80 bg-muted/20 p-4 grid gap-3 md:grid-cols-[1fr_1.8fr_0.9fr_auto] items-start"
                  >
                    <FormField
                      control={form.control}
                      name={`expertise.${index}.programId`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Program</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={(value) => {
                              field.onChange(value);
                              form.setValue(
                                `expertise.${index}.materiBlock`,
                                "",
                              );
                            }}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full bg-background">
                                <SelectValue placeholder="Pilih program" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {programs.map((program) => (
                                <SelectItem key={program.id} value={program.id}>
                                  {program.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`expertise.${index}.materiBlock`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Blok Materi</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={!selectedProgramId}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full bg-background">
                                <SelectValue placeholder="Pilih blok materi" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {blockOptions.map((block) => (
                                <SelectItem
                                  key={`${block.programId}-${block.materiBlock}`}
                                  value={block.materiBlock}
                                >
                                  {block.materiBlock}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`expertise.${index}.level`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Level</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full bg-background">
                                <SelectValue placeholder="Pilih level" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {expertiseLevelOptions.map((levelOption) => (
                                <SelectItem
                                  key={levelOption.value}
                                  value={levelOption.value}
                                >
                                  {levelOption.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="flex md:pt-7 justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Hapus keahlian"
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        onClick={() => {
                          if (expertiseFieldArray.fields.length === 1) return;
                          expertiseFieldArray.remove(index);
                        }}
                        disabled={expertiseFieldArray.fields.length === 1}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}

              {form.formState.errors.expertise?.message ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.expertise.message}
                </p>
              ) : null}
            </CardContent>
          </Card>

          {/* Card 3: Tarif (Opsional) */}
          <Card className="rounded-[24px]">
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                    <Banknote className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-base">Tarif Mengajar</CardTitle>
                      <Badge variant="secondary">Opsional</Badge>
                    </div>
                    <CardDescription>
                      Bisa diisi sekarang atau dilengkapi nanti dari halaman detail instruktur.
                    </CardDescription>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => ratesFieldArray.append(EMPTY_RATE)}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Tambah Tarif
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {ratesFieldArray.fields.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-muted/20 px-4 py-6 text-center">
                  <Banknote className="h-6 w-6 text-muted-foreground/70 mb-2" />
                  <p className="text-sm font-medium text-foreground">
                    Belum ada tarif yang ditambahkan
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Bagian ini boleh dikosongkan dan diatur kapan saja nanti.
                  </p>
                </div>
              ) : (
                ratesFieldArray.fields.map((row, index) => {
                  const selectedProgramId = form.watch(
                    `rates.${index}.programId`,
                  );
                  const blockOptions = programBlocks.filter(
                    (block) => block.programId === selectedProgramId,
                  );

                  return (
                    <div
                      key={row.id}
                      className="rounded-2xl border border-border/80 bg-muted/20 p-4 grid gap-3 md:grid-cols-[1fr_1.5fr_0.9fr_1.1fr_auto] items-start"
                    >
                      <FormField
                        control={form.control}
                        name={`rates.${index}.programId`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Program</FormLabel>
                            <Select
                              value={field.value}
                              onValueChange={(value) => {
                                field.onChange(value);
                                form.setValue(
                                  `rates.${index}.materiBlock`,
                                  "",
                                );
                              }}
                            >
                              <FormControl>
                                <SelectTrigger className="w-full bg-background">
                                  <SelectValue placeholder="Program" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {programs.map((program) => (
                                  <SelectItem key={program.id} value={program.id}>
                                    {program.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`rates.${index}.materiBlock`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Blok Materi</FormLabel>
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                              disabled={!selectedProgramId}
                            >
                              <FormControl>
                                <SelectTrigger className="w-full bg-background">
                                  <SelectValue placeholder="Blok materi" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {blockOptions.map((block) => (
                                  <SelectItem
                                    key={`${block.programId}-${block.materiBlock}`}
                                    value={block.materiBlock}
                                  >
                                    {block.materiBlock}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`rates.${index}.mode`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Mode</FormLabel>
                            <Select
                              value={field.value}
                              onValueChange={field.onChange}
                            >
                              <FormControl>
                                <SelectTrigger className="w-full bg-background">
                                  <SelectValue placeholder="Mode" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="offline">Offline</SelectItem>
                                <SelectItem value="online">Online</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`rates.${index}.rateAmount`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Tarif (Rp)</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                inputMode="decimal"
                                placeholder="0"
                                className="bg-background"
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <div className="flex md:pt-7 justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Hapus tarif"
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          onClick={() => ratesFieldArray.remove(index)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Card 4: Rekening (Opsional) */}
          <Card className="rounded-[24px]">
            <CardHeader className="pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                    <Landmark className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-base">Rekening Pembayaran</CardTitle>
                      <Badge variant="secondary">Opsional</Badge>
                    </div>
                    <CardDescription>
                      Bisa diisi sekarang atau dilengkapi nanti dari halaman detail instruktur.
                    </CardDescription>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <FormField
                  control={form.control}
                  name="bankAccount.bankName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Bank</FormLabel>
                      <FormControl>
                        <Input placeholder="Contoh: BCA, Mandiri" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="bankAccount.accountNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nomor Rekening</FormLabel>
                      <FormControl>
                        <Input placeholder="Nomor rekening" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="bankAccount.accountHolder"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nama Pemilik</FormLabel>
                      <FormControl>
                        <Input placeholder="Sesuai buku tabungan" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-3 items-start">
                <div className="md:col-span-2">
                  <FormField
                    control={form.control}
                    name="bankAccount.notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Catatan{" "}
                          <span className="text-muted-foreground font-normal">
                            (opsional)
                          </span>
                        </FormLabel>
                        <FormControl>
                          <Input placeholder="Catatan rekening (mis. cabang)" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="bankAccount.isPrimary"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center gap-2.5 rounded-xl border border-border/80 bg-muted/20 px-3.5 py-2.5 md:mt-6">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) =>
                            field.onChange(checked === true)
                          }
                        />
                      </FormControl>
                      <FormLabel className="!mt-0 cursor-pointer text-sm font-normal">
                        Jadikan rekening utama
                      </FormLabel>
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Kolom Kanan: Status, Ringkasan Live & Aksi (Sticky) */}
        <div className="xl:col-span-4 space-y-6 xl:sticky xl:top-6">
          <Card className="rounded-[24px]">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">Status &amp; Ringkasan</CardTitle>
              <CardDescription>
                Pratinjau kelengkapan data sebelum disimpan.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Preview Profil Mini */}
              <div className="flex items-start gap-3 rounded-2xl border border-border/80 bg-muted/30 p-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                  {initials}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {watchedName.trim() || "Nama belum diisi"}
                    </p>
                    <Badge
                      variant={watchedIsActive ? "default" : "secondary"}
                      className="shrink-0"
                    >
                      {watchedIsActive ? "Aktif" : "Nonaktif"}
                    </Badge>
                  </div>
                  <div className="space-y-0.5 text-xs text-muted-foreground">
                    <p className="flex items-center gap-1.5 truncate">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {watchedEmail?.trim() || "Email belum diisi"}
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5 truncate">
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {watchedPhone?.trim() || "Telepon belum diisi"}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Status Aktif Switch */}
              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between gap-3 rounded-2xl border border-border/80 p-3.5">
                    <div className="space-y-0.5">
                      <FormLabel className="text-sm font-medium">
                        Instruktur Aktif
                      </FormLabel>
                      <p className="text-xs text-muted-foreground">
                        Tersedia untuk rekomendasi alokasi jadwal.
                      </p>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <Separator />

              {/* Checklist Kelengkapan */}
              <div className="space-y-2.5">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Kelengkapan Data
                </p>
                <ul className="space-y-2 text-sm">
                  <li className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-foreground">
                      {isProfileReady ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                      Profil Dasar
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {isProfileReady ? "Siap" : "Wajib"}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-foreground">
                      {isExpertiseReady ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                      Keahlian Mengajar
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {validExpertiseCount > 0
                        ? `${validExpertiseCount} dipilih`
                        : "Min. 1"}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-foreground">
                      {validRatesCount > 0 ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground/60 shrink-0" />
                      )}
                      Tarif Mengajar
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {validRatesCount > 0
                        ? `${validRatesCount} tarif`
                        : "Opsional"}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-foreground">
                      {isBankComplete ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : isBankPartial ? (
                        <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground/60 shrink-0" />
                      )}
                      Rekening Pembayaran
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {isBankComplete
                        ? "Lengkap"
                        : isBankPartial
                          ? "Belum lengkap"
                          : "Opsional"}
                    </span>
                  </li>
                </ul>
              </div>

              <Separator />

              {/* Aksi Utama */}
              <div className="flex flex-col gap-2.5">
                <Button type="submit" className="w-full" disabled={pending}>
                  {pending ? "Menyimpan..." : "Simpan Instruktur"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => router.back()}
                  disabled={pending}
                >
                  Batal
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </form>
    </Form>
  );
}
