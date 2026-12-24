"""Genera il class diagram draw.io del database di masso-web: docs/diagrams/class-diagram.drawio.

Il diagramma va tenuto allineato a `backend/src/db/schema.ts`: a ogni modifica dello schema
(tabelle, colonne, vincoli, enum) si aggiorna questo file e lo si rilancia, nello stesso commit
della migration. Il file .drawio è il risultato, non da modificare a mano: una modifica a mano
andrebbe persa alla prossima generazione (se qualcuno l'ha ritoccato in draw.io, prima si porta
qui quella modifica).

    python scripts/dev/generate-class-diagram.py [docs/diagrams/class-diagram.drawio]

Per vederlo come immagine, con draw.io installato (Windows):

    "C:/Program Files/draw.io/draw.io.exe" -x -f png -s 1 -o /percorso/class-diagram.png docs/diagrams/class-diagram.drawio

Legenda: blu = tabella esistente, verde = contratti (nuovo), giallo = enumerazione, grigio =
autenticazione e sistema; PK in blu, FK in rosso, colonne aggiunte di recente in verde; "[1]" =
NOT NULL; "/attributo" = derivato, calcolato e non salvato.

Ogni associazione è un segmento dritto tra due lati affacciati, con le ancore calcolate
dalle coordinate assolute: niente incroci e niente tratti condivisi (salvo il tronco della
generalizzazione, che in UML è voluto).
"""
import os
import sys
from xml.sax.saxutils import escape

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..", "..", "docs", "diagrams", "class-diagram.drawio"
)
W = 290
HEAD = 30
ENUM_HEAD = 44
ROW = 20

NEW = "fillColor=#d5e8d4;strokeColor=#82b366;"
NEW_ROW = "fontColor=#2d7a2d;fontStyle=1;"
ENUM = "fillColor=#fff2cc;strokeColor=#d6b656;"
AUTH = "fillColor=#f5f5f5;strokeColor=#666666;"
EXISTING = "fillColor=#dae8fc;strokeColor=#6c8ebf;"
PK_COLOR = "#1f5fbf"
FK_COLOR = "#c62828"
PK_ROW = f"fontColor={PK_COLOR};fontStyle=1;"
FK_ROW = f"fontColor={FK_COLOR};fontStyle=1;"

cells = []
box = {}  # key -> (id, x, y, h)
counter = [0]


def nid(prefix):
    counter[0] += 1
    return f"{prefix}{counter[0]}"


def cls(key, title, x, y, rows, color=EXISTING, stereotype=None, new_rows=()):
    cid = nid("c")
    head = ENUM_HEAD if stereotype else HEAD
    h = head + ROW * len(rows) + 8
    box[key] = (cid, x, y, h)
    if stereotype:
        label = f"«{stereotype}»&lt;br&gt;&lt;b&gt;{escape(title)}&lt;/b&gt;"
        font = "fontStyle=0;"
    else:
        label = escape(title)
        font = "fontStyle=1;"
    style = (
        f"swimlane;html=1;{font}align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;"
        f"startSize={head};horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;"
        f"marginBottom=0;fontSize=12;{color}"
    )
    cells.append(
        f'<mxCell id="{cid}" value="{label}" style="{style}" vertex="1" parent="1">'
        f'<mxGeometry x="{x}" y="{y}" width="{W}" height="{h}" as="geometry"/></mxCell>'
    )
    for i, r in enumerate(rows):
        value = escape(r)
        if i in new_rows:
            extra = NEW_ROW
        elif " PK" in r:
            extra = PK_ROW
            if " FK" in r:
                # Chiave primaria che è anche esterna: riga blu, ma la sigla FK resta rossa.
                value = escape(escape(r).replace(" FK", f' <font color="{FK_COLOR}">FK</font>'), {'"': "&quot;"})
        elif " FK" in r:
            extra = FK_ROW
        else:
            extra = ""
        cells.append(
            f'<mxCell id="{nid("r")}" value="{value}" style="text;html=1;strokeColor=none;fillColor=none;align=left;'
            f"verticalAlign=top;spacingLeft=6;spacingRight=4;overflow=hidden;rotatable=0;fontSize=11;"
            f'points=[[0,0.5],[1,0.5]];portConstraint=eastwest;{extra}" vertex="1" parent="{cid}">'
            f'<mxGeometry y="{head + ROW * i}" width="{W}" height="{ROW}" as="geometry"/></mxCell>'
        )


def enum(key, title, x, y, values):
    cls(key, title, x, y, values, color=ENUM, stereotype="enumeration")


def anchor(key, side, at):
    """Ancora sul lato `side` di `key`, alla coordinata assoluta `at` (y per left/right, x per top/bottom)."""
    _, x, y, h = box[key]
    if side in ("left", "right"):
        return (1 if side == "right" else 0), round((at - y) / h, 4)
    return round((at - x) / W, 4), (1 if side == "bottom" else 0)


def end_label(parent, text, pos, side, gap=6):
    # La molteplicità sta sempre fuori dal box: a destra del punto per i lati right/top/bottom,
    # a sinistra per il lato left; sotto la linea quando l'estremo è sul fondo di un box.
    align = "right" if side == "left" else "left"
    dx = -gap if side == "left" else gap
    dy = 18 if side == "bottom" else 0
    cells.append(
        f'<mxCell id="{nid("l")}" value="{escape(text)}" style="edgeLabel;resizable=0;html=1;align={align};'
        f'verticalAlign=bottom;fontSize=11;labelBackgroundColor=none;" vertex="1" connectable="0" parent="{parent}">'
        f'<mxGeometry x="{pos}" relative="1" as="geometry"><mxPoint x="{dx}" y="{dy}" as="offset"/>'
        "</mxGeometry></mxCell>"
    )


def edge(src, src_side, tgt, tgt_side, at, m_src=None, m_tgt=None, style="", tgt_at=None, pts=()):
    eid = nid("e")
    ex, ey = anchor(src, src_side, at)
    nx, ny = anchor(tgt, tgt_side, at if tgt_at is None else tgt_at)
    waypoints = ""
    if pts:
        waypoints = '<Array as="points">' + "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in pts) + "</Array>"
    cells.append(
        f'<mxCell id="{eid}" value="" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=none;'
        f"exitX={ex};exitY={ey};exitDx=0;exitDy=0;entryX={nx};entryY={ny};entryDx=0;entryDy=0;{style}\" "
        f'edge="1" parent="1" source="{box[src][0]}" target="{box[tgt][0]}">'
        f'<mxGeometry relative="1" as="geometry">{waypoints}</mxGeometry></mxCell>'
    )
    if m_src:
        end_label(eid, m_src, -1, src_side, 20 if "diamond" in style else 6)
    if m_tgt:
        end_label(eid, m_tgt, 1, tgt_side)


GREEN = "strokeColor=#82b366;strokeWidth=2;"
COMPOSITION = "startArrow=diamondThin;startFill=1;startSize=14;"
GENERALIZATION = "endArrow=block;endFill=0;endSize=14;"

CL, C0, C1, C2, C3, C4, C5 = -340, 40, 420, 800, 1180, 1580, 1960


def mid(key):
    return box[key][1] + W / 2


# ================= Classi =================
# --- Riparazioni ---
cls("device", "Device", C1, 40, [
    "+ id: int PK",
    "+ name: text UQ [1]  {case-insensitive}",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
])
cls("issue", "Issue", C1, 200, [
    "+ id: int PK",
    "+ description: text UQ [1]  {case-insensitive}",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
])
# Sotto CustomerDeviceType: il suo posto in C0 serve a CustomerFile, e un'enumerazione non ha linee.
enum("paymethod", "PaymentMethod", CL, 1350, ["non_paid", "cash", "card"])
# Accanto a Intervention, nel posto di InterventionType: in alto a destra non lo raggiungeva nessuna linea.
cls("technician", "Technician", C3, 530, [
    "+ id: int PK",
    "+ first_name: text [1]",
    "+ last_name: text",
    "+ phone_number: text",
    "+ vat_number: text UQ",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
])
cls("collaborator", "Collaborator", C2, 240, [
    "+ id: int PK",
    "+ first_name: text [1]",
    "+ last_name: text",
    "+ phone_number: text",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
])

# --- Clienti e interventi ---
cls("customer", "Customer", C1, 490, [
    "+ id: int PK",
    "+ kind: text [1]  {private | company}",
    "+ company_name: text  {solo e sempre per company}",
    "+ first_name: text  {obbligatorio per private; referente}",
    "+ last_name: text",
    "+ phone_number: text [1]",
    "+ phone_number_secondary: text",
    "+ email: text",
    "+ city: text",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
])
cls("intervention", "Intervention", C2, 490, [
    "+ id: int PK",
    "+ type: InterventionType [1]",
    "+ description: text",
    "+ problem: text  {lab: obbligatorio solo con difetto «Altro»}",
    "+ note: text",
    "+ price: int  {lab: anche aperto; NULL se non dovuto}",
    "+ payment_method: PaymentMethod [1]",
    "+ settlement: InterventionSettlement [0..1]",
    "+ invoice_number: string [0..1]  {stesso cliente}",
    "+ invoice_date: date [0..1]",
    "+ status: InterventionStatus [1]",
    "+ intervention_date: date [1]",
    "+ start_time: time",
    "+ end_time: time  {mai sul lab}",
    "+ password: text  {solo lab}",
    "+ data_backup: boolean [1]  {solo lab}",
    "+ charger: boolean [1]  {solo lab}",
    "+ alerted: boolean [1]  {solo lab}",
    "+ picked_up: boolean [1]  {solo lab}",
    "+ technician_price: int  {solo lab, con technician_id}",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
    "+ customer_id: int FK [1]",
    "+ collaborator_id: int FK  {obbligatorio se chiuso}",
    "+ contract_id: int FK",
    "+ customer_device_id: int FK",
    "+ device_id: int FK  {solo lab, con issue_id}",
    "+ issue_id: int FK  {solo lab, con device_id}",
    "+ technician_id: int FK  {solo lab; → Technician}",
], new_rows=(6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 23, 24, 25, 26, 27, 28))
enum("inttype", "InterventionType", C3, 740, ["material_delivery", "customer_site", "remote", "lab"])
enum("intstatus", "InterventionStatus", C4, 900, ["scheduled", "completed"])
enum("intsettle", "InterventionSettlement", C3, 900, ["{NULL = aperto, sse status = scheduled}", "paid  {payment_method <> non_paid}", "to_invoice", "invoiced  {sse invoice_number e invoice_date}", "not_due  {payment_method = non_paid}", "contract  {sse contract_id; non_paid}"])

# --- File dei clienti (0073) ---
# In alto a sinistra, libero: CustomerFile in C0 sopra il corridoio di PurchaseItem (y 470),
# CustomerFolder accanto in CL, sopra PurchaseItem.
cls("folder", "CustomerFolder", CL, 40, [
    "+ id: int PK",
    "+ name: text [1]  {UQ nella cartella madre}",
    "+ created_at: datetime [1]",
    "+ customer_id: int FK [1]  {→ Customer; UQ con id}",
    "+ parent_id: int FK  {stesso cliente; NULL = radice}",
], color=NEW)
cls("file", "CustomerFile", C0, 40, [
    "+ id: int PK",
    "+ file_name: text [1]  {UQ nella cartella fra i non eliminati}",
    "+ size_bytes: int [1]  {>= 0 (anche vuoto), al massimo 99 MB}",
    "+ content_type: text",
    "+ uploaded_at: datetime [1]",
    "+ nas_copied_at: datetime  {NULL = non ancora sul NAS}",
    "+ deleted_at: datetime  {resta 30 giorni per il NAS}",
    "+ customer_id: int FK [1]",
    "+ folder_id: int FK  {stesso cliente; NULL = radice}",
    "+ uploaded_by: int FK  {→ User, SET NULL}",
    "{il contenuto: data/customer-files/[id]}",
], color=NEW)

# --- Contratti (nuovo) ---
cls("provider", "Provider", C0, 800, [
    "+ id: int PK",
    "+ provider_name: text UQ [1]  {case-insensitive}",
    "+ first_name: text",
    "+ last_name: text",
    "+ email: text UQ [1]",
    "+ phone_number: text UQ [1]",
    "+ logo_data_url: text  {PNG/JPEG per i PDF}",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
], color=NEW)
cls("signed", "SignedContract", C0, 1070, [
    "+ contract_id: int PK FK [1]",
    "+ file_name: text [1]",
    "+ size_bytes: int [1]  {> 0, al massimo 15 MB}",
    "+ uploaded_at: datetime [1]",
    "{il PDF: data/signed-contracts/[contract_id].pdf}",
], color=NEW)
enum("cstatus", "ContractStatus", C0, 1240, ["draft", "active", "cancelled", "/expired  (derivato)"])
cls("contract", "Contract", C1, 800, [
    "+ id: int PK",
    "+ type: ContractType [1]",
    "+ status: ContractStatus [1]",
    "+ term_months: int [1]  {da 1 a 120}",
    "+ billing_months: int [0..1]  {solo noleggio, da 1 a 120}",
    "+ note: text",
    "+ start_date: date [1]",
    "+ /end_date: date",
    "+ /effective_status: ContractStatus",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
    "+ customer_id: int FK [1]",
    "+ provider_id: int FK [1]",
], color=NEW)
# Dispositivi del cliente: a sinistra della colonna C0, in linea con Customer (y 490).
cls("custdev", "CustomerDevice", CL, 490, [
    "+ id: int PK",
    "+ type: CustomerDeviceType [1]",
    "+ name: text [1]",
    "+ serial_number: text [0..1]  {UQ per cliente}",
    "+ model: text  {marca e modello}",
    "+ install_date: date",
    "+ note: text",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
    "+ customer_id: int FK [1]  {UQ con id}",
], color=NEW, new_rows=(5,))
# Lista condivisa «Da acquistare», sopra CustomerDevice (stessa colonna): la voce tolta resta nello
# storico (removed_at) finché un job orario non la cancella. Le FK verso User (SET NULL) non hanno
# una linea, perché User sta all'altro capo del diagramma: stanno nelle righe.
cls("purchase", "PurchaseItem", CL, 240, [
    "+ id: int PK",
    "+ material: text [1]  {non vuoto}",
    "+ quantity: int [1]  {> 0, di serie 1}",
    "+ note: text",
    "+ customer_id: int FK",
    "+ created_by_user_id: int FK  {→ User, SET NULL}",
    "+ removed_at: datetime  {NULL = in lista}",
    "+ removed_by_user_id: int FK  {→ User, SET NULL}",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
])
enum("custdevtype", "CustomerDeviceType", CL, 1120, ["pc_desktop", "notebook", "server", "nas", "printer", "copier", "firewall", "cash_register"])
cls("contdev", "ContractDevice", CL, 980, [
    "+ contract_id: int PK FK [1]",
    "+ customer_device_id: int PK FK [1]",
    "+ customer_id: int FK [1]",
], color=NEW)
cls("rental", "Rental", C1, 1160, [
    "{nessuna tabella: contract.type = rental}",
    "{la fatturazione sta in contract.billing_months}",
    "{fattura posticipata: start_date + k × billing_months}",
], color=NEW)
# Gli avvisi di fatturazione al fornitore, 3 giorni prima di ogni scadenza: sotto Rental.
cls("rbalert", "RentalBillingAlert", C1, 1290, [
    "+ contract_id: int PK FK [1]  {→ Contract, CASCADE}",
    "+ due_date: date PK [1]  {fine del periodo}",
    "+ notified_at: datetime [1]",
    "+ sent_at: datetime  {concluso; null = da ritentare}",
], color=NEW, new_rows=(0, 1, 2, 3))
enum("ctype", "ContractType", C1, 1420, ["assistance", "rental"])
cls("assistance", "Assistance", C2, 1160, [
    "+ contract_id: int PK FK [1]",
    "+ contract_type: text [1]  {sempre assistance}",
    "+ package: AssistancePackage [1]",
    "+ included_hours: int  {copia del listino; null = illimitate}",
    "+ price_cents: int [1]  {copia del listino, IVA esclusa}",
    "+ custom_priority: int  {solo custom, 1-4}",
    "+ custom_typology: text  {solo custom, facoltativa}",
    "+ custom_covered_types: InterventionType[]",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
    "+ /used_hours: decimal  {mese o contratto}",
    "+ /remaining_hours: decimal",
], color=NEW, new_rows=(5, 6, 7))
enum("asstype", "AssistancePackage", C1, 1540, ["remote_20", "remote_40", "ready_20", "ready_40", "ready_60", "support_base", "support_plus", "firewall", "custom"])
cls("alert", "AssistanceHoursAlert", C2, 1470, [
    "+ contract_id: int PK FK [1]",
    "+ month: date PK [1]",
    "+ kind: AlertKind PK [1]",
    "+ notified_at: datetime [1]",
], color=NEW)
enum("alertkind", "AlertKind", C2, 1640, ["warning", "exhausted"])
# Il promemoria di fatturazione dell'assistenza (15 giorni dopo ogni anniversario dell'inizio): sotto AlertKind, collegato ad Assistance dal corridoio a destra.
cls("invreminder", "ContractInvoiceReminder", C2, 1790, [
    "+ id: int PK [1]",
    "+ contract_id: int FK [1]  {→ Contract, CASCADE}",
    "+ period_start: date [1]  {anniversario dell'inizio}",
    "+ created_at: datetime [1]",
    "+ sent_at: datetime  {concluso; null = da ritentare}",
    "{UNIQUE (contract_id, period_start)}",
], color=NEW, new_rows=(0, 1, 2, 3, 4))

note_id = nid("n")
note = (
    "&lt;b&gt;Pacchetti di assistenza&lt;/b&gt; (listino nel codice, IVA esclusa)&lt;br&gt;"
    "{package → ore → prezzo → priorità → interventi che le scalano}&lt;br&gt;"
    "• remote_20 → 20 h nei 12 mesi → 400 € → 4 → remote&lt;br&gt;"
    "• remote_40 → 40 h nei 12 mesi → 720 € → 4 → remote&lt;br&gt;"
    "• ready_20 → 20 h nei 12 mesi → 500 € → 3 → remote, customer_site, lab&lt;br&gt;"
    "• ready_40 → 40 h nei 12 mesi → 900 € → 3 → idem&lt;br&gt;"
    "• ready_60 → 60 h nei 12 mesi → 1.230 € → 3 → idem&lt;br&gt;"
    "• support_base → 80 h nei 12 mesi → 1.600 € → 2 → idem&lt;br&gt;"
    "• support_plus → 150 h nei 12 mesi → 2.500 € → 1 → idem&lt;br&gt;"
    "• firewall → ore illimitate → 150 € → 2 → idem&lt;br&gt;"
    "• custom → «Personalizzato», una tantum: ore (o illimitate), prezzo,&lt;br&gt;"
    "  priorità e interventi coperti scelti per il contratto, durata libera&lt;br&gt;"
    "  (custom_priority e custom_covered_types obbligatori solo con custom,&lt;br&gt;"
    "  custom_* NULL per gli altri: CHECK)&lt;br&gt;"
    "included_hours e price_cents sono una copia del listino, scritta dal&lt;br&gt;"
    "server alla creazione e a ogni cambio di pacchetto (nessun CHECK).&lt;br&gt;&lt;br&gt;"
    "&lt;b&gt;Ore usate&lt;/b&gt;&lt;br&gt;"
    "/used_hours = somma (end_time − start_time) degli interventi&lt;br&gt;"
    "&lt;i&gt;completed&lt;/i&gt; collegati e coperti dal pacchetto:&lt;br&gt;"
    "• ogni pacchetto: su tutto il contratto (12 mesi; custom: term_months)&lt;br&gt;"
    "• firewall: contate ma senza limite, nessun avviso&lt;br&gt;"
    "/remaining_hours = included_hours − used_hours (anche negativo)&lt;br&gt;&lt;br&gt;"
    "&lt;b&gt;Email al provider&lt;/b&gt;, una volta per periodo ciascuna&lt;br&gt;"
    "(una riga in AssistanceHoursAlert per contratto, periodo e tipo;&lt;br&gt;"
    "periodo = mese; per support il mese di start_date):&lt;br&gt;"
    "• warning quando used ≥ 80% di included_hours&lt;br&gt;"
    "• exhausted quando used ≥ 100%&lt;br&gt;"
    "Se le ore tornano sotto soglia la riga si cancella (riarmo);&lt;br&gt;"
    "cambiando pacchetto si cancellano tutte le righe del contratto.&lt;br&gt;&lt;br&gt;"
    "&lt;b&gt;Contratto&lt;/b&gt;&lt;br&gt;"
    "/end_date = start_date + term_months&lt;br&gt;"
    "{expired derivato: active e oggi ≥ end_date, non salvato}&lt;br&gt;"
    "{intervention.customer_id = contract.customer_id}&lt;br&gt;"
    "{intervention.customer_device_id: un dispositivo del cliente&lt;br&gt;"
    " dell'intervento, con o senza contratto; non nel laboratorio}&lt;br&gt;"
    "{intervention.type compatibile con package}&lt;br&gt;"
    "{contratto active e start_date ≤ intervention_date &lt; end_date}&lt;br&gt;"
    "{package di listino: term_months = 12}"
)
cells.append(
    f'<mxCell id="{note_id}" value="{note}" style="shape=note;whiteSpace=wrap;html=1;size=16;align=left;'
    f'verticalAlign=top;spacingLeft=8;spacingTop=4;fontSize=11;fillColor=#ffffff;strokeColor=#82b366;" vertex="1" parent="1">'
    f'<mxGeometry x="{C3}" y="1160" width="420" height="560" as="geometry"/></mxCell>'
)

# --- Cassa (migration 0062): nel vuoto sotto Technician (sotto la linea Collaborator-User); CASCADE su intervention (laboratori compresi, dalla 0066). ---
cls("cash", "CashMovement", C3, 270, [
    "+ id: int PK",
    "+ kind: CashMovementKind [1]",
    "+ amount_cents: int [1]  {> 0; il segno lo dà il tipo}",
    "+ occurred_at: datetime [1]",
    "+ reason: text  {solo aggiunta e prelievo, non vuota}",
    "+ intervention_id: int FK UQ  {→ Intervention}",
    "+ created_by_user_id: int FK  {→ User, SET NULL}",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
], color=NEW, new_rows=tuple(range(10)))
enum("cashkind", "CashMovementKind", C4, 760, ["intervention  {intervention_id; pagato in contanti}", "deposit  {aggiunta manuale}", "withdrawal  {prelievo manuale}"])

# --- Autenticazione e sistema ---
cls("user", "User", C4, 40, [
    "+ id: int PK",
    "+ username: text UQ [1]",
    "+ password_hash: text [1]",
    "+ must_change_password: boolean [1]",
    "+ active: boolean [1]",
    "+ totp_secret: text",
    "+ totp_confirmed_at: datetime",
    "+ totp_last_step: int",
    "+ known_device_labels: text",
    "+ collaborator_id: int FK {→ Collaborator, SET NULL}",
    "+ preferences: jsonb [1]",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
], color=AUTH, new_rows=(9,))
cls("session", "Session", C5, 40, [
    "+ token_hash: text PK",
    "+ user_id: int FK [1]",
    "+ expires_at: datetime [1]",
    "+ created_at: datetime [1]",
    "+ last_seen_at: datetime [1]",
    "+ user_agent: text",
    "+ device_hash: text",
], color=AUTH)
cls("userdevice", "UserDevice", C5, 240, [
    "+ user_id: int PK FK [1]",
    "+ device_hash: text PK [1]",
    "+ name: text [1]",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
], color=AUTH)
cls("recovery", "UserRecoveryCode", C4, 370, [
    "+ id: int PK",
    "+ user_id: int FK [1]",
    "+ code_hash: text [1]  {UQ con user_id}",
    "+ used_at: datetime",
    "+ created_at: datetime [1]",
], color=AUTH)
cls("notification", "Notification", C5, 430, [
    "+ id: int PK",
    "+ dedupe_key: text UQ [1]",
    "+ severity: NotificationSeverity [1]",
    "+ title: text [1]",
    "+ message: text",
    "+ link: text",
    "+ occurrences: int [1]",
    "+ last_occurred_at: datetime [1]",
    "+ dismissed_at: datetime",
    "+ created_at: datetime [1]",
    "+ updated_at: datetime",
], color=AUTH)
enum("severity", "NotificationSeverity", C5, 730, ["info", "warning"])
cls("emaillog", "EmailLog", C5, 830, [
    "+ id: int PK",
    "+ kind: EmailKind [1]",
    "+ recipient: text [1]",
    "+ subject: text [1]",
    "+ body: text  {NULL per customer}",
    "+ error: text  {NULL = inviata}",
    "+ link: text",
    "+ sent_at: datetime [1]  {si tengono 90 giorni}",
], color=AUTH, new_rows=tuple(range(8)))
enum("emailkind", "EmailKind", C5, 1070, ["alert", "provider", "customer"])

# ================= Associazioni (tutte segmenti dritti) =================
# Device e Issue stanno in C1 (dove c'era Report): i due gomiti passano nel corridoio fra C1 e C2.
edge("device", "right", "intervention", "left", 100, "0..1", "0..*", tgt_at=520, pts=[(775, 100), (775, 520)])
edge("issue", "right", "intervention", "left", 260, "0..1", "0..*", tgt_at=560, pts=[(755, 260), (755, 560)])
edge("collaborator", "bottom", "intervention", "top", mid("collaborator"), "0..1", "0..*")
edge("customer", "right", "intervention", "left", 600, "1", "0..*")
edge("customer", "bottom", "contract", "top", mid("customer"), "1", "0..*")
edge("provider", "right", "contract", "left", 900, "1", "0..*")
edge("customer", "left", "custdev", "right", 600, "1", "0..*")
edge("custdev", "bottom", "contdev", "top", mid("custdev"), "1", "0..*")
# Dal lato alto di Customer, nel corridoio fra Customer e il corridoio sopra (y 470), fino a PurchaseItem.
edge("customer", "top", "purchase", "right", C1 + 30, "0..1", "0..*", tgt_at=470, pts=[(C1 + 30, 470)])
# File dei clienti: da Customer in su fino a CustomerFile, sopra il corridoio di PurchaseItem (y 470).
edge("customer", "top", "file", "bottom", C1 + 60, "1", "0..*", tgt_at=C0 + 250,
     pts=[(C1 + 60, 440), (C0 + 250, 440)])
edge("folder", "right", "file", "left", 100, "0..1", "0..*", style=COMPOSITION)
# La cartella madre: un anello sotto e a sinistra di CustomerFolder.
edge("folder", "bottom", "folder", "left", CL + 60, "0..1", "0..*", style=COMPOSITION, tgt_at=110,
     pts=[(CL + 60, 205), (CL - 25, 205), (CL - 25, 110)])
edge("contract", "left", "contdev", "right", 1044, "1", "0..*", style=COMPOSITION)
edge("contract", "left", "signed", "right", 1085, "1", "0..1", style=COMPOSITION)
edge("assistance", "top", "intervention", "bottom", C2 + 225, "0..1", "0..*", style=GREEN)
edge("rental", "top", "contract", "bottom", mid("rental"), style=GENERALIZATION)
edge("rental", "bottom", "rbalert", "top", mid("rental"), "1", "0..*", style=COMPOSITION)
gen_y = 1138
edge("assistance", "top", "contract", "bottom", mid("assistance"), style=GENERALIZATION,
     tgt_at=mid("contract"), pts=[(mid("assistance"), gen_y), (mid("contract"), gen_y)])
cells.append(
    f'<mxCell id="{nid("l")}" value="{{complete, disjoint}}" style="text;html=1;align=left;fontSize=11;'
    f'fontStyle=2;" vertex="1" parent="1"><mxGeometry x="{mid("contract") + 12}" y="{gen_y + 1}" width="140" height="20" as="geometry"/></mxCell>'
)
edge("assistance", "bottom", "alert", "top", mid("assistance"), "1", "0..*", style=COMPOSITION)
edge("assistance", "right", "invreminder", "right", 1420, "1", "0..*", style=COMPOSITION,
     tgt_at=1830, pts=[(C2 + W + 30, 1420), (C2 + W + 30, 1830)])
ax, ay = anchor("assistance", "right", 1190)
cells.append(
    f'<mxCell id="{nid("e")}" style="endArrow=none;dashed=1;html=1;strokeColor=#82b366;exitX=0;exitY=0.3;exitDx=0;exitDy=0;'
    f'entryX={ax};entryY={ay};entryDx=0;entryDy=0;" edge="1" parent="1" source="{note_id}" target="{box["assistance"][0]}">'
    f'<mxGeometry relative="1" as="geometry"/></mxCell>'
)
edge("user", "right", "session", "left", 100, "1", "0..*", style=COMPOSITION)
edge("user", "right", "userdevice", "left", 290, "1", "0..*", style=COMPOSITION)
edge("user", "bottom", "recovery", "top", mid("user"), "1", "0..*", style=COMPOSITION)
edge("collaborator", "right", "user", "left", 260, "0..1", "0..*")
# Dal lato destro di Intervention al lato sinistro di CashMovement, con un piccolo scarto nel corridoio.
edge("intervention", "right", "cash", "left", 520, "0..1", "0..1", tgt_at=440)
# Il tecnico esterno del laboratorio: dritto da Technician, che sta accanto a Intervention.
edge("technician", "left", "intervention", "right", 600, "0..1", "0..*")
# Il dispositivo del cliente dell'intervento (0067): sotto Customer, nel corridoio fra Customer e
# Contract. Incrocia soltanto la linea Customer-Contract, con un ponticello.
edge("custdev", "right", "intervention", "left", 690, "0..1", "0..*", tgt_at=774,
     style="jumpStyle=arc;jumpSize=10;", pts=[(395, 690), (395, 774)])

# ================= Legenda =================
legend = [("Tabella esistente", EXISTING), ("Nuovo (contratti)", NEW), ("Enumerazione", ENUM), ("Autenticazione / sistema", AUTH)]
for i, (text, color) in enumerate(legend):
    cells.append(
        f'<mxCell id="{nid("g")}" value="{escape(text)}" style="rounded=0;html=1;fontSize=11;{color}" vertex="1" parent="1">'
        f'<mxGeometry x="{C4 + (i % 2) * 150}" y="{580 + (i // 2) * 40}" width="140" height="28" as="geometry"/></mxCell>'
    )
cells.append(
    f'<mxCell id="{nid("g")}" value="&lt;font color=&quot;#1f5fbf&quot;&gt;&lt;b&gt;PK&lt;/b&gt;&lt;/font&gt; chiave primaria · &lt;font color=&quot;#c62828&quot;&gt;&lt;b&gt;FK&lt;/b&gt;&lt;/font&gt; chiave esterna · &lt;font color=&quot;#2d7a2d&quot;&gt;&lt;b&gt;verde&lt;/b&gt;&lt;/font&gt; colonna nuova&lt;br&gt;[1] = NOT NULL · UQ = univoco&lt;br&gt;/attributo = derivato (calcolato, non salvato)" '
    f'style="text;html=1;fontSize=11;align=left;verticalAlign=top;" vertex="1" parent="1">'
    f'<mxGeometry x="{C4}" y="660" width="380" height="56" as="geometry"/></mxCell>'
)

xml = (
    '<mxfile host="Electron"><diagram id="masso-db" name="Class diagram">'
    '<mxGraphModel dx="1600" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" '
    'fold="1" page="0" pageScale="1" pageWidth="2400" pageHeight="1500" math="0" shadow="0"><root>'
    '<mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(cells) + "</root></mxGraphModel></diagram></mxfile>"
)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(xml)
print("ok", len(cells))
