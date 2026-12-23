import { z } from "zod";
import { insuranceCoverOptions } from "@/content/insurance";

/**
 * Insurance enquiry contract (D-164), shared by the form and the Server Action. Two kinds on one page:
 * "cover" (a customer wants their goods insured) and "advertise" (an insurance company wants to advertise).
 */
export const insuranceEnquiryTypes = ["cover", "advertise"] as const;
export type InsuranceEnquiryType = (typeof insuranceEnquiryTypes)[number];

const coverValues = insuranceCoverOptions.map((option) => option.value) as [string, ...string[]];

const contact = {
  email: z.string().trim().pipe(z.email("Enter a valid email address, like name@example.com.")),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s()-]{7,20}$/, "Enter a valid phone number, including the country code if outside Nigeria."),
};

const coverSchema = z.object({
  type: z.literal("cover"),
  name: z.string().trim().min(2, "Enter your name or business name.").max(120, "Use 120 characters or fewer."),
  ...contact,
  cover: z.enum(coverValues, "Choose what you would like to insure."),
  value: z.string().trim().max(100, "Use 100 characters or fewer.").optional().default(""),
  location: z.string().trim().min(2, "Enter your town and state.").max(200, "Use 200 characters or fewer."),
  message: z.string().trim().max(2000, "Use 2,000 characters or fewer.").optional().default(""),
  consent: z.literal("yes", "Confirm that we may share these details with an insurance company."),
});

const advertiseSchema = z.object({
  type: z.literal("advertise"),
  company: z.string().trim().min(2, "Enter the insurance company's name.").max(120, "Use 120 characters or fewer."),
  name: z.string().trim().min(2, "Enter the contact person's name.").max(120, "Use 120 characters or fewer."),
  ...contact,
  message: z
    .string()
    .trim()
    .min(10, "Tell us briefly about the cover you offer and how you would like to advertise.")
    .max(2000, "Use 2,000 characters or fewer."),
  consent: z.literal("yes", "Confirm that we may use these details to respond to your enquiry."),
});

export const insuranceEnquirySchema = z.discriminatedUnion("type", [coverSchema, advertiseSchema], "Choose an enquiry type.");

export type InsuranceEnquiry = z.infer<typeof insuranceEnquirySchema>;
export type InsuranceEnquiryField = keyof z.infer<typeof coverSchema> | keyof z.infer<typeof advertiseSchema>;

/** Result returned by the Server Action to the form. Values are echoed back so nothing typed is lost. */
export type InsuranceFormState =
  | { status: "idle" }
  | { status: "invalid"; fieldErrors: Partial<Record<InsuranceEnquiryField, string>>; values: Record<string, string> }
  | { status: "error"; message: string; values: Record<string, string> }
  | { status: "success"; reference: string; email: string };

export const coverLabel = (value: string) => insuranceCoverOptions.find((option) => option.value === value)?.label ?? value;
