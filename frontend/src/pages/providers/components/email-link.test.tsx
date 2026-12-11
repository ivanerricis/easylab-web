import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import EmailLink from "./email-link";

describe("EmailLink", () => {
    it("rende l'email come link mailto", () => {
        render(<EmailLink value="info@fornitore.it" />);

        expect(screen.getByRole("link", { name: "info@fornitore.it" })).toHaveAttribute(
            "href",
            "mailto:info@fornitore.it"
        );
    });
});
