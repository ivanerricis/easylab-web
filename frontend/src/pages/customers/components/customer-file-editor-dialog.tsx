import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";
import CustomDialog, { wideFormDialogClassName } from "@/components/dialogs/customDialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import MarkdownText from "@/components/markdown-text";
import { getApiErrorMessage } from "@/lib/api";
import {
    getCustomerFileContent,
    isMarkdownFileName,
    saveCustomerFileContent,
    type CustomerFileDto,
} from "@/lib/api/customerFiles";

type CustomerFileEditorDialogProps = {
    customerId: number;
    file: CustomerFileDto;
    onClose: () => void;
    /** Dopo il salvataggio: il file salvato ha un id nuovo, la lista va ricaricata. */
    onSaved: (file: CustomerFileDto) => void;
};

/**
 * Scrivere e modificare un file di testo o Markdown del cliente. Il Markdown ha l'anteprima in una
 * seconda tab. Caricato solo quando si apre (import dinamico): la libreria Markdown non pesa sul
 * resto dell'app.
 */
const CustomerFileEditorDialog = ({ customerId, file, onClose, onSaved }: CustomerFileEditorDialogProps) => {
    const [original, setOriginal] = useState<string | null>(null);
    const [content, setContent] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const isMarkdown = isMarkdownFileName(file.fileName);

    useEffect(() => {
        let cancelled = false;

        getCustomerFileContent(customerId, file.id).then(
            (result) => {
                if (!cancelled) {
                    setOriginal(result.content);
                    setContent(result.content);
                }
            },
            (error: unknown) => {
                if (!cancelled) {
                    toast.error(getApiErrorMessage(error, "Impossibile aprire il file"));
                    onClose();
                }
            }
        );

        return () => {
            cancelled = true;
        };
        // Solo all'apertura: `onClose` cambia a ogni render di chi apre il dialogo.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [customerId, file.id]);

    const isDirty = original !== null && content !== original;

    const handleSave = async () => {
        if (isSaving || original === null) {
            return;
        }

        try {
            setIsSaving(true);
            const saved = await saveCustomerFileContent(customerId, file.id, content);
            toast.success(`«${saved.fileName}» salvato`);
            onSaved(saved);
            onClose();
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Salvataggio non riuscito"));
        } finally {
            setIsSaving(false);
        }
    };

    const editor = (
        <Textarea
            aria-label={`Contenuto di ${file.fileName}`}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            disabled={original === null}
            placeholder={
                original === null ? "Caricamento..." : isMarkdown ? "# Titolo\n\nScrivi qui..." : "Scrivi qui..."
            }
            className="h-[55dvh] resize-none font-mono text-sm"
            onKeyDown={(event) => {
                // Ctrl+S salva, come in un editor; il browser altrimenti salverebbe la pagina.
                if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
                    event.preventDefault();
                    void handleSave();
                }
            }}
        />
    );

    return (
        <CustomDialog
            open
            onOpenChange={(open) => {
                if (!open) {
                    onClose();
                }
            }}
            title={file.fileName}
            contentClassName={wideFormDialogClassName}
            confirmLabel="Salva"
            confirmIcon={Save}
            confirmDisabled={!isDirty || isSaving}
            onCancel={onClose}
            onConfirm={() => void handleSave()}
            isDirty={isDirty}
            preventOutsideClose={isSaving}
            content={
                <div className="pb-4">
                    {isMarkdown ? (
                        <Tabs defaultValue="write">
                            <TabsList>
                                <TabsTrigger value="write">Scrivi</TabsTrigger>
                                <TabsTrigger value="preview">Anteprima</TabsTrigger>
                            </TabsList>
                            <TabsContent value="write">{editor}</TabsContent>
                            <TabsContent value="preview">
                                <div className="h-[55dvh] overflow-auto rounded-md border p-3 break-words">
                                    {content.trim() ? (
                                        <MarkdownText>{content}</MarkdownText>
                                    ) : (
                                        <p className="text-muted-foreground">Niente da mostrare.</p>
                                    )}
                                </div>
                            </TabsContent>
                        </Tabs>
                    ) : (
                        editor
                    )}
                </div>
            }
        />
    );
};

export default CustomerFileEditorDialog;
