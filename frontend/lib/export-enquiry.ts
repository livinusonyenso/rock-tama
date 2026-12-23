import { z } from "zod";
import { enquiryProductOptions } from "@/lib/enquiry";

/** Export enquiry contract (D-165), shared by the form and the Server Action. Products: every listed pack, or several. */
const productValues = enquiryProductOptions.map((option) => option.value) as [string, ...string[]];

export const exportEnquirySchema = z.object({
  type: z.literal("export"),
  company: z.string().trim().min(2, "Enter your company or business name.").max(120, "Use 120 characters or fewer."),
  name: z.string().trim().min(2, "Enter the contact person's name.").max(120, "Use 120 characters or fewer."),
  email: z.string().trim().pipe(z.email("Enter a valid email address, like name@example.com.")),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s()-]{7,20}$/, "Enter a valid phone number, including the country code."),
  country: z.string().trim().min(2, "Enter the country you are exporting to.").max(80, "Use 80 characters or fewer."),
  collection: z.string().trim().max(200, "Use 200 characters or fewer.").optional().default(""),
  product: z.enum(productValues, "Choose the product you would like to export."),
  quantity: z.string().trim().min(1, "Enter roughly how much you need.").max(100, "Use 100 characters or fewer."),
  message: z.string().trim().max(2000, "Use 2,000 characters or fewer.").optional().default(""),
  consent: z.literal("yes", "Confirm that we may use these details to respond to your enquiry."),
});

export type ExportEnquiry = z.infer<typeof exportEnquirySchema>;
export type ExportEnquiryField = keyof ExportEnquiry;

export type ExportFormState =
  | { status: "idle" }
  | { status: "invalid"; fieldErrors: Partial<Record<ExportEnquiryField, string>>; values: Record<string, string> }
  | { status: "error"; message: string; values: Record<string, string> }
  | { status: "success"; reference: string; email: string };
