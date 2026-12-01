import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useReactToPrint } from "react-to-print";
import { ComponentToPrint } from "../../components/ComponentToPrint/index";
import { v4 as uuidv4 } from "uuid";
import { gql, useQuery } from "@apollo/client";
import { useCreateTicketPaymentMutation } from "../../generated/graphql";
import { TypeOptions, toast } from "react-toastify";
import { Settings2, Ticket as TicketIcon } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs-line";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { PriceCard } from "@/components/ui/PriceCard";
import { FacilityDot } from "@/components/ui/FacilityMark";
import { FACILITIES, FACILITY_ORDER, facilityGroup } from "@/lib/facility";
import { can, usePermissions } from "@/lib/access";
import TicketPriceConfigPage from "../TicketConfig/TicketPriceConfig";

/** The desktop shell's print bridge; absent in a plain browser. */
const printBridge = () =>
  (window as unknown as { electronAPI?: { printComponent1?: (url: string, cb: (r: unknown) => void) => void; printComponent?: (url: string, cb: (r: unknown) => void) => void } })
    .electronAPI;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const notify = (message: string, auto_Close: boolean | number, toastType: TypeOptions) => {
  if (!toast.isActive("alert")) {
    toast(message, { autoClose: auto_Close ? 500 : false, toastId: "alert", type: toastType });
  }
};

const datetime_format = (date_time: string | Date) => {
  const date = new Date(date_time);
  return (
    date.toLocaleDateString("fr-CA") +
    " " +
    date.toLocaleTimeString(navigator.language, { hour: "2-digit", minute: "2-digit" })
  );
};

// ─── GraphQL ─────────────────────────────────────────────────────────────────

const GET_TICKET_CONFIGS = gql`
  query GetTicketPriceConfigs {
    GetTicketPriceConfigs {
      config_id price label age_group
      facilities { facility_id name code }
    }
  }
`;

// ─── Sale tab ────────────────────────────────────────────────────────────────

function TicketSale() {
  const { t } = useTranslation();
  const [uuid, setUuid] = useState("");
  const [price, setPrice] = useState(0);
  const [seller, setSeller] = useState("");
  const [activeId, setActiveId] = useState<number | null>(null);

  const { data: configData, loading: configLoading } = useQuery(GET_TICKET_CONFIGS, {
    fetchPolicy: "no-cache",
  });

  const allConfigs: any[] = configData?.GetTicketPriceConfigs ?? [];

  // Prices are filed under the facility they grant; a product that grants more
  // than one is filed under the combination heading. Groups with no prices are
  // not drawn at all — an empty heading teaches nothing.
  const groups = useMemo(
    () =>
      FACILITY_ORDER.map((code) => ({
        code,
        meta: FACILITIES[code],
        label: t(`ticket.column.${code.toLowerCase()}`),
        cards: allConfigs
          .filter((cfg) => facilityGroup(cfg.facilities) === code)
          .sort((a, b) => a.price - b.price),
      })).filter((g) => g.cards.length > 0),
    [allConfigs, t]
  );

  const componentRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const handlePrint1 = async (target: HTMLIFrameElement) => {
    return new Promise(() => {
      const data = target.contentWindow!.document.documentElement.outerHTML;
      const blob = new Blob([data], { type: "text/html; charset=utf-8" });
      const url = URL.createObjectURL(blob);
      printBridge()?.printComponent1?.(url, (response) => {
        console.log("Main: ", response);
      });
    });
  };

  const handlePrint = useReactToPrint({
    content: () => componentRef.current,
    print: async (printIframe: HTMLIFrameElement) => {
      await handlePrint1(printIframe);
    },
  });

  const [createTicketPayment] = useCreateTicketPaymentMutation();

  const handleSelect = async (cfg: any) => {
    setActiveId(cfg.config_id);
    setPrice(cfg.price);
    const sellerName = localStorage.getItem("display_name") || "";
    setSeller(sellerName);
    const uid = (await uuidv4()).slice(0, 16);
    setUuid(uid);
    buttonRef.current?.click();

    const result = await createTicketPayment({
      variables: {
        userId: parseInt(localStorage.getItem("user_id") ?? "0"),
        price: cfg.price,
        ticketCode: uid + "Ticket",
      },
    });

    if (result.data?.CreateTicketPayment.success) {
      notify("Success", true, "success");
      await new Promise((r) => setTimeout(r, 700));
    } else {
      notify(String(result.errors ?? "Error"), 5000, "error");
    }
    setActiveId(null);
  };

  const isLoading = activeId !== null;

  return (
    <div className="space-y-6">
      <PageHeader titleKey="menu.sellTicket" subtitle={t("ticket.sellHint")} />

      {/* Hidden print button */}
      <button ref={buttonRef} className="hidden" onClick={handlePrint} />

      {configLoading ? (
        <div className="space-y-6" role="status" aria-live="polite">
          {[0, 1].map((g) => (
            <div key={g}>
              <Skeleton className="h-5 w-28" />
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-[8.5rem] rounded-lg" />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : allConfigs.length === 0 ? (
        <div className="rounded-lg border border-rule bg-card">
          <EmptyState
            icon={TicketIcon}
            title={t("ticket.noPrices")}
            description={t("ticket.noPricesHint")}
          />
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.code} aria-label={group.label} className="min-w-0">
              <div className="mb-2 flex items-center gap-2">
                <FacilityDot code={group.code} />
                <h2 className="text-sm font-semibold text-ink">{group.label}</h2>
                <span className="figure text-caption text-ink-soft">{group.cards.length}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {group.cards.map((cfg) => (
                  <PriceCard
                    key={cfg.config_id}
                    price={cfg.price}
                    ageGroup={cfg.age_group}
                    facilities={cfg.facilities}
                    busy={activeId === cfg.config_id}
                    disabled={isLoading && activeId !== cfg.config_id}
                    onSelect={() => handleSelect(cfg)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Hidden print template */}
      <div className="hidden">
        <ComponentToPrint
          ref={componentRef}
          price={price}
          name={seller}
          date={datetime_format(new Date())}
          uuid={uuid + "Ticket"}
        />
      </div>
    </div>
  );
}

// ─── Page: Sale + Config tabs (Config needs "ticket.price") ──────────────────

export default function Ticket() {
  const { t } = useTranslation();
  const permissions = usePermissions();
  const canSell = can(permissions, "ticket.sell");
  const canPrice = can(permissions, "ticket.price");

  // One of the two alone shows just that screen — no tabs.
  if (!canPrice) return <TicketSale />;
  if (!canSell) return <TicketPriceConfigPage />;

  return (
    <Tabs defaultValue="sale" className="space-y-4">
      <TabsList>
        <TabsTrigger value="sale">
          <TicketIcon aria-hidden="true" /> {t("ticket.sale")}
        </TabsTrigger>
        <TabsTrigger value="config">
          <Settings2 aria-hidden="true" /> {t("ticket.priceSetup")}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="sale">
        <TicketSale />
      </TabsContent>
      <TabsContent value="config">
        <TicketPriceConfigPage />
      </TabsContent>
    </Tabs>
  );
}
