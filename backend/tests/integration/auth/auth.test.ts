
import "../../setup/integration-setup.js";

import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import request from "supertest";

import app from "../../../src/app.js";

import { env } from "../../../src/config/env.config.js";

import { registerDependencies } from "../../../src/di/register-dependencies.js";

import { UserModel } from "../../../src/modules/auth/infrastructure/models/user.model.js";

import {
  UserRole,
  AccountStatus,
  VerificationStatus,
  CookieName,
  HttpStatusCode,
} from "../../../src/shared/constants/enums/index.js";

const AUTH_URL = `${env.API_PREFIX}/auth`;

const ORIGIN = new URL(env.CLIENT_URL).origin;

const PASSWORD = "DriveFlow@Test123";

const NEW_PASSWORD = "DriveFlow@New456";

const createCredentials = (
  email: string,
  password = PASSWORD,
) => ({
  email,
  password,
});

const registerStudent = async (email: string) => {
  return request(app)
    .post(`${AUTH_URL}/register/student`)
    .set("Origin", ORIGIN)
    .send(createCredentials(email));
};

const registerStaff = async (email: string) => {
  return request(app)
    .post(`${AUTH_URL}/register/staff`)
    .set("Origin", ORIGIN)
    .send(createCredentials(email));
};

beforeAll(() => {
  registerDependencies();
});

describe("Authentication API Integration", () => {
  describe("Account Registration", () => {
    it("should register a student successfully", async () => {
      const response = await registerStudent(
        "student@example.com",
      );

      expect(response.status).toBe(
        HttpStatusCode.CREATED,
      );

      expect(response.body.success).toBe(true);

      const user = await UserModel.findOne({
        email: "student@example.com",
      });

      expect(user).not.toBeNull();
      expect(user?.securityVersion).toBe(1);

      expect(user?.role).toBe(UserRole.STUDENT);

      expect(user?.accountStatus).toBe(
        AccountStatus.ACTIVE,
      );

      expect(user?.verificationStatus).toBe(
        VerificationStatus.INCOMPLETE,
      );
    });

    it("should register a staff account successfully", async () => {
      const response = await registerStaff(
        "staff@example.com",
      );

      expect(response.status).toBe(
        HttpStatusCode.CREATED,
      );

      const user = await UserModel.findOne({
        email: "staff@example.com",
      });

      expect(user?.role).toBe(UserRole.STAFF);

      expect(user?.verificationStatus).toBe(
        VerificationStatus.INCOMPLETE,
      );
    });

    it("should reject duplicate email registration", async () => {
      await registerStudent("duplicate@example.com");

      const response = await registerStudent(
        "duplicate@example.com",
      );

      expect(response.status).toBe(
        HttpStatusCode.CONFLICT,
      );

      expect(response.body.success).toBe(false);
    });

    it("should reject duplicate emails across roles", async () => {
      await registerStudent("shared@example.com");

      const response = await registerStaff(
        "shared@example.com",
      );

      expect(response.status).toBe(
        HttpStatusCode.CONFLICT,
      );
    });

    it("should reject invalid registration data", async () => {
      const response = await request(app)
        .post(`${AUTH_URL}/register/student`)
        .set("Origin", ORIGIN)
        .send({
          email: "invalid-email",
          password: "123",
        });

      expect(response.status).toBe(
        HttpStatusCode.BAD_REQUEST,
      );

      expect(response.body.success).toBe(false);
    });

    it("should prevent role injection during registration", async () => {
      const response = await request(app)
        .post(`${AUTH_URL}/register/student`)
        .set("Origin", ORIGIN)
        .send({
          email: "injection@example.com",
          password: PASSWORD,
          role: UserRole.SUPER_ADMIN,
        });

      expect(response.status).toBe(
        HttpStatusCode.BAD_REQUEST,
      );

      expect(
        await UserModel.countDocuments({
          email: "injection@example.com",
        }),
      ).toBe(0);
    });
  });

  describe("Login and Current User", () => {
    it("should log in and return authentication cookies", async () => {
      const email = "login@example.com";

      await registerStudent(email);

      const response = await request(app)
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(response.status).toBe(
        HttpStatusCode.OK,
      );

      expect(response.body.success).toBe(true);

      const cookies = response.get("Set-Cookie");

      expect(cookies).toBeDefined();

      const cookieHeader = Array.isArray(cookies)
        ? cookies.join("\n")
        : String(cookies);

      expect(cookieHeader).toContain(
        `${CookieName.ACCESS_TOKEN}=`,
      );

      expect(cookieHeader).toContain(
        `${CookieName.REFRESH_TOKEN}=`,
      );

      expect(cookieHeader).toContain("HttpOnly");

      const body = JSON.stringify(response.body);

      expect(body).not.toContain("passwordHash");
      expect(body).not.toContain('"accessToken"');
      expect(body).not.toContain('"refreshToken"');
    });

    it("should reject incorrect login credentials", async () => {
      const email = "incorrect@example.com";

      await registerStudent(email);

      const response = await request(app)
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(
          createCredentials(
            email,
            "WrongPassword123",
          ),
        );

      expect(response.status).toBe(
        HttpStatusCode.UNAUTHORIZED,
      );
    });

    it("should return the authenticated user profile", async () => {
      const email = "profile@example.com";

      await registerStudent(email);

      const agent = request.agent(app);

      const loginResponse = await agent
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(loginResponse.status).toBe(
        HttpStatusCode.OK,
      );

      const response = await agent
        .get(`${AUTH_URL}/me`);

      expect(response.status).toBe(
        HttpStatusCode.OK,
      );

      expect(response.body.success).toBe(true);

      expect(
        JSON.stringify(response.body),
      ).toContain(email);

      expect(
        JSON.stringify(response.body),
      ).not.toContain("passwordHash");
    });

    it("should reject unauthenticated profile requests", async () => {
      const response = await request(app)
        .get(`${AUTH_URL}/me`);

      expect(response.status).toBe(
        HttpStatusCode.UNAUTHORIZED,
      );
    });

    it("should reject blocked accounts during login", async () => {
      const email = "blocked@example.com";

      await registerStudent(email);

      await UserModel.updateOne(
        { email },
        {
          $set: {
            accountStatus: AccountStatus.BLOCKED,
          },
        },
      );

      const response = await request(app)
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(response.status).toBe(
        HttpStatusCode.FORBIDDEN,
      );
    });
  });

  describe("Session Management", () => {
    it("should refresh authentication tokens", async () => {
      const email = "refresh@example.com";

      await registerStudent(email);

      const agent = request.agent(app);

      const loginResponse = await agent
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(loginResponse.status).toBe(
        HttpStatusCode.OK,
      );

      const response = await agent
        .post(`${AUTH_URL}/refresh`)
        .set("Origin", ORIGIN);

      expect(response.status).toBe(
        HttpStatusCode.OK,
      );

      expect(response.body.success).toBe(true);

      expect(response.get("Set-Cookie")).toBeDefined();

      expect(response.get("Set-Cookie")).not.toEqual(
        loginResponse.get("Set-Cookie"),
      );
    });

    it("should reject refresh requests without a token", async () => {
      const response = await request(app)
        .post(`${AUTH_URL}/refresh`)
        .set("Origin", ORIGIN);

      expect(response.status).toBe(
        HttpStatusCode.UNAUTHORIZED,
      );
    });

    it("should log out and prevent further authenticated requests", async () => {
      const email = "logout@example.com";

      await registerStudent(email);

      const agent = request.agent(app);

      const loginResponse = await agent
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(loginResponse.status).toBe(
        HttpStatusCode.OK,
      );

      const logoutResponse = await agent
        .post(`${AUTH_URL}/logout`)
        .set("Origin", ORIGIN);

      expect(logoutResponse.status).toBe(
        HttpStatusCode.OK,
      );

      const profileResponse = await agent
        .get(`${AUTH_URL}/me`);

      expect(profileResponse.status).toBe(
        HttpStatusCode.UNAUTHORIZED,
      );
    });

    it("should change the account password successfully", async () => {
      const email = "password@example.com";

      await registerStudent(email);

      const agent = request.agent(app);

      const loginResponse = await agent
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(loginResponse.status).toBe(
        HttpStatusCode.OK,
      );

      const response = await agent
        .patch(`${AUTH_URL}/change-password`)
        .set("Origin", ORIGIN)
        .send({
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        });

      expect(response.status).toBe(
        HttpStatusCode.OK,
      );

      const profileResponse = await agent
        .get(`${AUTH_URL}/me`);

      expect(profileResponse.status).toBe(
        HttpStatusCode.UNAUTHORIZED,
      );

      const oldPasswordResponse = await request(app)
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(createCredentials(email));

      expect(oldPasswordResponse.status).toBe(
        HttpStatusCode.UNAUTHORIZED,
      );

      const newPasswordResponse = await request(app)
        .post(`${AUTH_URL}/login`)
        .set("Origin", ORIGIN)
        .send(
          createCredentials(email, NEW_PASSWORD),
        );

      expect(newPasswordResponse.status).toBe(
        HttpStatusCode.OK,
      );
    });
  });

  describe("CSRF Protection", () => {
    it("should reject unsafe requests without an origin", async () => {
      const response = await request(app)
        .post(`${AUTH_URL}/register/student`)
        .send(
          createCredentials("csrf@example.com"),
        );

      expect(response.status).toBe(
        HttpStatusCode.FORBIDDEN,
      );
    });

    it("should reject requests from unauthorized origins", async () => {
      const response = await request(app)
        .post(`${AUTH_URL}/register/student`)
        .set("Origin", "https://unauthorized.example.com")
        .send(
          createCredentials("origin@example.com"),
        );

      expect(response.status).toBe(
        HttpStatusCode.FORBIDDEN,
      );
    });
  });
});
