import { useAuth } from "@/components/use-auth";
import { getApiErrorMessage } from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

/** «Esci»: dal menu utente dell'intestazione e, sul telefono, da «Altro». */
export const useLogout = () => {
    const { logout } = useAuth();
    const navigate = useNavigate();

    return async () => {
        try {
            await logout();
            // Niente `state.from`: dopo un logout esplicito il prossimo login (magari di un
            // altro utente, specie su un'app installata condivisa) deve atterrare sulla
            // dashboard, non riaprire la pagina su cui ci si trovava.
            navigate("/login", { replace: true });
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile disconnettersi"));
        }
    };
};
