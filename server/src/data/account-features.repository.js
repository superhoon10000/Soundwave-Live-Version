import { UsernameConflictError } from "./account-profile.repository.js";

/**
 * Database access for registration, password changes and profile pictures.
 */
export function createAccountFeaturesRepository(database) {
  if (!database || typeof database.query !== "function") {
    throw new TypeError(
      "Account features repository requires a database with query()."
    );
  }

  return {
    async createUser({ username, passwordHash }) {
      try {
        const result = await database.query(
          `INSERT INTO users (username, password_hash, role)
           VALUES ($1, $2, 'user')
           RETURNING id, username, role`,
          [username, passwordHash]
        );
        return result.rows[0];
      } catch (error) {
        if (error.code === "23505" && error.constraint === "users_username_unique") {
          throw new UsernameConflictError();
        }
        throw error;
      }
    },

    async findPasswordHashByUserId(userId) {
      const result = await database.query(
        "SELECT password_hash FROM users WHERE id = $1",
        [userId]
      );
      return result.rows[0]?.password_hash ?? null;
    },

    async updatePasswordHash(userId, passwordHash) {
      const result = await database.query(
        "UPDATE users SET password_hash = $1 WHERE id = $2",
        [passwordHash, userId]
      );
      return result.rowCount === 1;
    },

    async findAvatarByUserId(userId) {
      const result = await database.query(
        "SELECT content_type, image FROM user_avatars WHERE user_id = $1",
        [userId]
      );
      return result.rows[0] ?? null;
    },

    async saveAvatar(userId, contentType, image) {
      await database.query(
        `INSERT INTO user_avatars (user_id, content_type, image)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE
         SET content_type = EXCLUDED.content_type,
             image = EXCLUDED.image,
             updated_at = NOW()`,
        [userId, contentType, image]
      );
    },

    async deleteAvatar(userId) {
      await database.query(
        "DELETE FROM user_avatars WHERE user_id = $1",
        [userId]
      );
    }
  };
}
