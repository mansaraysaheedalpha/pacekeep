import { z } from "zod";

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z.string().min(1, "Enter your password."),
});

export type SignInInput = z.infer<typeof signInSchema>;

// Join code shape: prefix-XXXX-XXXX, all uppercase Crockford-ish alphabet.
const JOIN_CODE_REGEX = /^[A-Z]{2,8}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Name is too long."),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password is too long."),
  joinCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(JOIN_CODE_REGEX, "Join code looks like TEAM-XXXX-XXXX."),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
