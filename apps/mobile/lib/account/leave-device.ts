// What a deleted account leaves on the phone (docs/adr/0009-account-deletion.md). Once the server has
// deleted it, every step runs whatever the one before did: a failing sign-out must not keep the
// deleted user's session, data and notifications on the device. Pure, unit-tested with `npm test`.

export type LeaveDeviceSteps = {
	/** supabase-js's own sign-out of this device (may throw or report an error) */
	signOut: () => Promise<unknown>;
	/** Removes the stored session itself, in case the sign-out did not */
	forgetSession: () => Promise<unknown>;
	/** Clears what the account left on the device: caches, drafts, notifications, files */
	clearDevice: () => void;
};

/** Runs every step; a step's failure is logged and never stops the next one */
export async function leaveDevice(
	steps: LeaveDeviceSteps,
	warn: (message: string, error: unknown) => void = () => {},
): Promise<void> {
	try {
		await steps.signOut();
	} catch (error) {
		warn("Sign-out after deleting the account:", error);
	}
	try {
		await steps.forgetSession();
	} catch (error) {
		warn("Stored session:", error);
	}
	try {
		steps.clearDevice();
	} catch (error) {
		warn("Device clean-up:", error);
	}
}
