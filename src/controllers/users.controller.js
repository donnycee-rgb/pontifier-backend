import {
  insertUser,
  selectUsersFiltered,
  selectUserDetailStats,
  setUserActive,
  deleteUserById,
} from "../queries/users.queries.js";
import { hashPassword } from "../utils/password.utils.js";
import { generateInviteToken, hashInviteToken, inviteExpiry } from "../utils/invite.utils.js";
import crypto from "node:crypto";
import { successResponse } from "../utils/response.utils.js";
import { AppError } from "../utils/appError.js";
import { sendInviteEmail, isMailConfigured } from "../utils/mail.utils.js";


export async function listUsers(req, res, next) {
  try {
    const { role, college_id, is_active } = req.query;
    const rows = await selectUsersFiltered({ role, collegeId: college_id, isActive: is_active });
    res.json(successResponse({ users: rows }));
  } catch (e) {
    next(e);
  }
}

export async function createUser(req, res, next) {
  try {
    const { name, email, role, college_id } = req.body;
    if (role === "college_manager" && (college_id === undefined || college_id === null)) {
      throw new AppError(400, "college_id is required for college_manager");
    }
    if (role !== "college_manager" && college_id) {
      throw new AppError(400, "college_id must not be set for this role");
    }
    // No password is shared. The account gets an unusable random password and a one-time invite link;
    // the new member sets their own password through that link.
    const passwordHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
    const token = generateInviteToken();
    const expiresAt = inviteExpiry();
    const row = await insertUser({
      name,
      email,
      passwordHash,
      role,
      collegeId: role === "college_manager" ? college_id : null,
      createdBy: req.user.id,
      inviteTokenHash: hashInviteToken(token),
      inviteExpiresAt: expiresAt,
    });
    const base = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
    const inviteUrl = `${base}/invite/${token}`;

    // The email is sent in the background so creating a member is never held up by the mail server.
    // The link is returned too, so an admin can always share it by hand.
    const emailQueued = isMailConfigured();
    if (emailQueued) {
      sendInviteEmail({ name: row.name, email: row.email, link: inviteUrl, expiresAt }).catch((err) =>
        console.error("Invite email failed for", row.email, "-", err.message)
      );
    }

    res.status(201).json(
      successResponse({
        user: row,
        invite_url: inviteUrl,
        invite_expires_at: expiresAt,
        email_queued: emailQueued,
      })
    );
  } catch (e) {
    next(e);
  }
}

export async function deactivateUser(req, res, next) {
  try {
    const { id } = req.params;
    if (id === req.user.id) {
      throw new AppError(400, "You cannot deactivate your own account");
    }
    const updated = await setUserActive(id, false);
    if (!updated) {
      throw new AppError(404, "User not found");
    }
    res.json(successResponse({ user: updated }));
  } catch (e) {
    next(e);
  }
}

export async function activateUser(req, res, next) {
  try {
    const { id } = req.params;
    const updated = await setUserActive(id, true);
    if (!updated) {
      throw new AppError(404, "User not found");
    }
    res.json(successResponse({ user: updated }));
  } catch (e) {
    next(e);
  }
}

export async function getUserById(req, res, next) {
  try {
    const { id } = req.params;
    const detail = await selectUserDetailStats(id);
    if (!detail) {
      throw new AppError(404, "User not found");
    }
    res.json(successResponse({ user: detail }));
  } catch (e) {
    next(e);
  }
}

export async function deleteUser(req, res, next) {
  try {
    const { id } = req.params;
    if (id === req.user.id) {
      throw new AppError(400, "You cannot delete your own account");
    }
    await deleteUserById(id);
    res.json(successResponse({ message: "User deleted successfully" }));
  } catch (e) {
    next(e);
  }
}