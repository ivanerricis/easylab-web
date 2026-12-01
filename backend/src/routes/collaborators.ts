import { describeSubject } from "../middleware/auditContext";
import { z } from "zod";
import {
    createCollaborator,
    deleteCollaboratorById,
    getCollaboratorById,
    listCollaborators,
    updateCollaboratorById,
} from "../db/queries/collaborator";
import { personDisplayName } from "../db/queries/personName";
import { getLabConfig } from "../config/lab";
import { formatPhoneLabel } from "./formatting";
import { createCrudRouter } from "./crudRouter";
import { phoneNumberSchema } from "./phone";
import { registerSummaryPrintRoutes } from "./summaryPrint";

const collaboratorCreateBodySchema = z
    .object({
        firstName: z.string().trim().min(1).max(255),
        lastName: z.string().trim().min(1).max(255).nullable().optional(),
        phoneNumber: phoneNumberSchema.nullable().optional(),
    })
    .strict();

const collaboratorUpdateBodySchema = collaboratorCreateBodySchema
    .partial()
    .refine((value) => Object.keys(value).length > 0, {
        message: "È necessario specificare almeno un campo",
    });

/**
 * Intestazione dei due resoconti PDF del collaboratore. Riusa il riepilogo del cliente
 * (`subjectLabel` cambia le etichette), senza la riga dell'email, che il collaboratore non ha,
 * e con la colonna "Cliente", perché le voci sono di clienti diversi.
 */
const loadCollaboratorPrintContext = async (id: number) => {
    const collaborators = await getCollaboratorById(id);

    if (collaborators.length === 0) {
        return null;
    }

    const [collaborator] = collaborators;

    return {
        customerId: collaborator.id,
        customerName: personDisplayName(collaborator.firstName, collaborator.lastName),
        customerPhone: formatPhoneLabel(collaborator.phoneNumber),
        subjectLabel: "Collaboratore",
        showCustomerColumn: true,
        ...(await getLabConfig()),
    };
};

const collaboratorsRouter = createCrudRouter({
    audit: { noun: "collaboratore", describe: (row) => describeSubject(row.id, row.firstName, row.lastName) },
    notFoundMessage: "Collaboratore non trovato",
    createBodySchema: collaboratorCreateBodySchema,
    updateBodySchema: collaboratorUpdateBodySchema,
    queries: {
        list: listCollaborators,
        getById: getCollaboratorById,
        create: createCollaborator,
        update: updateCollaboratorById,
        remove: deleteCollaboratorById,
    },
    extraRoutes: (router) => {
        registerSummaryPrintRoutes(router, {
            filePrefix: "collaborator",
            notFoundMessage: "Collaboratore non trovato",
            loadContext: loadCollaboratorPrintContext,
            filterFor: (id) => ({ collaboratorId: id }),
        });
    },
});

export default collaboratorsRouter;
