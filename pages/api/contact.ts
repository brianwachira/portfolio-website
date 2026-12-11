import type { NextApiRequest, NextApiResponse } from "next";
import { randomUUID } from "node:crypto";

const emailPattern = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const submissionIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	if (req.method !== "POST") {
		res.setHeader("Allow", "POST");
		return res.status(405).json({ message: "Method not allowed." });
	}

	let body: unknown;
	try {
		body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
	} catch {
		return res.status(400).json({ message: "Invalid contact form data." });
	}

	if (!body || typeof body !== "object") {
		return res.status(400).json({ message: "Invalid contact form data." });
	}

	const fields = body as Record<string, unknown>;
	const name = typeof fields.name === "string" ? fields.name.trim() : "";
	const email = typeof fields.email === "string" ? fields.email.trim() : "";
	const message = typeof fields.message === "string" ? fields.message.trim() : "";

	if (!name || name.length > 120 || !emailPattern.test(email) ||
		email.length > 254 || !message || message.length > 5000) {
		return res.status(400).json({ message: "Enter a name, valid email address and message." });
	}

	const apiKey = process.env.CONTACT_RESEND_API_KEY;
	const receiver = process.env.RECEIVER_EMAIL;
	if (!apiKey || !receiver) {
		console.error("Contact email configuration is missing.");
		return res.status(503).json({ message: "The contact form is temporarily unavailable." });
	}

	const submissionId = typeof fields.submissionId === "string" && submissionIdPattern.test(fields.submissionId)
		? fields.submissionId
		: randomUUID();
	try {
		const response = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
				"Idempotency-Key": `portfolio-contact/${submissionId}`,
			},
			signal: AbortSignal.timeout(8000),
			body: JSON.stringify({
				from: "Brian Wachira Website <contact@alerts.brianwachira.dev>",
				to: [receiver],
				reply_to: email,
				subject: "New message from brianwachira.dev",
				text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
			}),
		});

		if (!response.ok) {
			console.error("Contact email rejected by Resend", response.status);
			return res.status(502).json({ message: "Your message could not be sent. Please try again." });
		}

		const { id } = await response.json();
		if (typeof id !== "string" || !id) throw new Error("Missing Resend email ID");
		console.info("Resend accepted contact form email", id);
		return res.status(200).json({ status: "Ok" });
	} catch {
		console.error("Contact email provider request failed.");
		return res.status(502).json({ message: "Your message could not be sent. Please try again." });
	}
}
