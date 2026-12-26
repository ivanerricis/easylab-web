import { useContext } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { PHONE_BREAKPOINT, PhoneHeaderSlotContext } from "@/lib/phoneHeader";

/** Dove disegnare titolo e pulsanti della pagina sul telefono (con un portale); `null` altrove. */
export const usePhoneHeaderSlot = () => {
    const slot = useContext(PhoneHeaderSlotContext);
    const isPhone = useIsMobile(PHONE_BREAKPOINT);

    return isPhone ? slot : null;
};
