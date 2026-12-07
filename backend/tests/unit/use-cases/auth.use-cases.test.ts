import { describe, it, expect, vi, beforeEach } from "vitest";
import { RegisterUserUseCase } from "../../../src/application/use-cases/auth/implementations/RegisterUserUseCase.js";
import { ResendOtpUseCase } from "../../../src/application/use-cases/auth/implementations/ResendOtpUseCase.js";
import { VerifyOtpUseCase } from "../../../src/application/use-cases/auth/implementations/VerifyOtpUseCase.js";
import { LoginUseCase } from "../../../src/application/use-cases/auth/implementations/LoginUseCase.js";
import { RequestPasswordResetUseCase } from "../../../src/application/use-cases/auth/implementations/RequestPasswordResetUseCase.js";
import { VerifyResetOtpUseCase } from "../../../src/application/use-cases/auth/implementations/VerifyResetOtpUseCase.js";
import { ResetPasswordUseCase } from "../../../src/application/use-cases/auth/implementations/ResetPasswordUseCase.js";
import { AppError } from "../../../src/domain/errors/AppError.js";
import type { IUserRepository } from "../../../src/domain/repositories/IUserRepository.js";
import type { IOtpRepository } from "../../../src/domain/repositories/IOtpRepository.js";
import type { ITokenService } from "../../../src/application/interfaces/ITokenService.js";
import type { IEmailService } from "../../../src/application/interfaces/IEmailService.js";
import type { IPasswordHasher } from "../../../src/application/interfaces/IPasswordHasher.js";
import type { IUser } from "../../../src/domain/entities/User.js";
import type { IOtp } from "../../../src/domain/entities/Otp.js";
import { BcryptPasswordHasher } from "../../../src/infrastructure/security/BcryptPasswordHasher.js";
import bcrypt from "bcryptjs";

describe("Auth Use Cases (Clean Architecture Unit Tests)", () => {
  let mockUserRepo: IUserRepository;
  let mockOtpRepo: IOtpRepository;
  let mockTokenService: ITokenService;
  let mockEmailService: IEmailService;
  let hasher: IPasswordHasher;

  beforeEach(() => {
    hasher = new BcryptPasswordHasher();
    mockUserRepo = {
      findByEmail: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      updatePassword: vi.fn(),
    } as unknown as IUserRepository;

    mockOtpRepo = {
      create: vi.fn().mockResolvedValue({ id: "otp-1", codeHash: "hashed-code" } as IOtp),
      findValid: vi.fn(),
      markAsUsed: vi.fn(),
      incrementAttempts: vi.fn(),
      deleteById: vi.fn().mockResolvedValue(true),
      deleteMany: vi.fn().mockResolvedValue(1),
    };

    mockTokenService = {
      generateAccessToken: vi.fn().mockReturnValue("jwt-token-xyz"),
      verifyAccessToken: vi.fn(),
    };

    mockEmailService = {
      sendOtp: vi.fn().mockResolvedValue(undefined),
      verifyConnection: vi.fn().mockResolvedValue({ success: true, message: "OK" }),
    };
  });

  describe("RegisterUserUseCase", () => {
    it("should initiate signup by generating OTP, persisting it, and sending email", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue(null);

      const useCase = new RegisterUserUseCase(mockUserRepo, mockOtpRepo, mockEmailService, hasher);
      const result = await useCase.execute({
        name: "Alice",
        email: "alice@example.com",
        password: "password123",
      });

      expect(result).toEqual({ success: true, message: "OTP sent to email" });
      expect(mockOtpRepo.create).toHaveBeenCalledTimes(1);
      expect(mockEmailService.sendOtp).toHaveBeenCalledTimes(1);
    });

    it("should delete prior pending signup OTPs before creating a new one", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue(null);

      const useCase = new RegisterUserUseCase(mockUserRepo, mockOtpRepo, mockEmailService, hasher);
      await useCase.execute({
        name: "Alice",
        email: "alice@example.com",
        password: "password123",
      });

      expect(mockOtpRepo.deleteMany).toHaveBeenCalledWith({
        email: "alice@example.com",
        purpose: "signup",
      });
    });

    it("should reject signup when email is already taken", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "user-1",
        name: "Existing",
        email: "alice@example.com",
      } as IUser);

      const useCase = new RegisterUserUseCase(mockUserRepo, mockOtpRepo, mockEmailService, hasher);
      await expect(
        useCase.execute({ name: "Alice", email: "alice@example.com", password: "pwd" })
      ).rejects.toThrow(AppError);
    });
  });

  describe("ResendOtpUseCase", () => {
    it("should delete prior pending OTPs, generate new code, and send email", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue(null);

      const useCase = new ResendOtpUseCase(mockUserRepo, mockOtpRepo, mockEmailService, hasher);
      const res = await useCase.execute({ email: "alice@example.com" });

      expect(res.success).toBe(true);
      expect(mockOtpRepo.deleteMany).toHaveBeenCalledWith({
        email: "alice@example.com",
        purpose: "signup",
      });
      expect(mockOtpRepo.create).toHaveBeenCalledTimes(1);
      expect(mockEmailService.sendOtp).toHaveBeenCalledTimes(1);
    });

    it("should reject resend if user is already registered and verified", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "user-1",
        name: "Alice",
        email: "alice@example.com",
      } as IUser);

      const useCase = new ResendOtpUseCase(mockUserRepo, mockOtpRepo, mockEmailService, hasher);
      await expect(useCase.execute({ email: "alice@example.com" })).rejects.toThrow(AppError);
    });
  });

  describe("VerifyOtpUseCase", () => {
    it("should verify valid OTP and create user", async () => {
      const code = "123456";
      const codeHash = await bcrypt.hash(code, 10);
      vi.mocked(mockOtpRepo.findValid).mockResolvedValue({
        id: "otp-1",
        email: "alice@example.com",
        codeHash,
      } as IOtp);

      vi.mocked(mockUserRepo.create).mockResolvedValue({
        id: "user-created-1",
        name: "Alice",
        email: "alice@example.com",
      } as IUser);

      const useCase = new VerifyOtpUseCase(mockUserRepo, mockOtpRepo, hasher);
      const user = await useCase.execute({
        email: "alice@example.com",
        otp: code,
        name: "Alice",
        password: "securepassword",
      });

      expect(user.id).toBe("user-created-1");
      expect(user.email).toBe("alice@example.com");
      expect(mockOtpRepo.markAsUsed).toHaveBeenCalledWith("otp-1");
    });
  });

  describe("LoginUseCase", () => {
    it("should verify credentials and return accessToken", async () => {
      const rawPassword = "password123";
      const hashedPassword = await bcrypt.hash(rawPassword, 10);

      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "u-123",
        name: "Bob",
        email: "bob@example.com",
        password: hashedPassword,
      } as IUser);

      const useCase = new LoginUseCase(mockUserRepo, mockTokenService, hasher);
      const result = await useCase.execute({ email: "bob@example.com", password: rawPassword });

      expect(result.accessToken).toBe("jwt-token-xyz");
      expect(result.user.id).toBe("u-123");
    });

    it("should reject invalid password with generic 401 Invalid credentials", async () => {
      const hashedPassword = await bcrypt.hash("correct-password", 10);

      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "u-123",
        name: "Bob",
        email: "bob@example.com",
        password: hashedPassword,
      } as IUser);

      const useCase = new LoginUseCase(mockUserRepo, mockTokenService, hasher);

      await expect(
        useCase.execute({ email: "bob@example.com", password: "wrong-password" })
      ).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid credentials",
      });
      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it("should reject unknown email and execute cached cost-12 dummy compare for timing protection", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue(null);
      const hashSpy = vi.spyOn(hasher, "hash");
      const compareSpy = vi.spyOn(hasher, "compare");

      const useCase = new LoginUseCase(mockUserRepo, mockTokenService, hasher);

      await expect(
        useCase.execute({ email: "missing@example.com", password: "any-password" })
      ).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid credentials",
      });

      await expect(
        useCase.execute({ email: "missing2@example.com", password: "another-password" })
      ).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid credentials",
      });

      expect(hashSpy).toHaveBeenCalledTimes(1);
      expect(hashSpy).toHaveBeenCalledWith(expect.any(String), 12);
      expect(compareSpy).toHaveBeenCalledTimes(2);
      const generatedHash = await hashSpy.mock.results[0]!.value;
      expect(generatedHash).toMatch(/^\$2[aby]\$12\$/);
      expect(compareSpy).toHaveBeenNthCalledWith(1, "any-password", generatedHash);
      expect(compareSpy).toHaveBeenNthCalledWith(2, "another-password", generatedHash);
      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it("should reject user without a stored password and run dummy compare", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "u-no-pwd",
        name: "NoPwd",
        email: "nopwd@example.com",
      } as IUser);
      const compareSpy = vi.spyOn(hasher, "compare");

      const useCase = new LoginUseCase(mockUserRepo, mockTokenService, hasher);

      await expect(
        useCase.execute({ email: "nopwd@example.com", password: "any-password" })
      ).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid credentials",
      });

      expect(compareSpy).toHaveBeenCalledTimes(1);
      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it("should never authenticate when user is missing even if dummy compare returns true", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue(null);
      const customHasher: IPasswordHasher = {
        hash: vi.fn().mockResolvedValue("mock-generated-hash"),
        compare: vi.fn().mockResolvedValue(true),
      };

      const useCase = new LoginUseCase(mockUserRepo, mockTokenService, customHasher);

      await expect(
        useCase.execute({ email: "ghost@example.com", password: "any-password" })
      ).rejects.toMatchObject({
        statusCode: 401,
        message: "Invalid credentials",
      });

      expect(customHasher.compare).toHaveBeenCalledTimes(1);
      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });
  });

  describe("RequestPasswordResetUseCase", () => {
    it("should issue a password reset OTP to existing user", async () => {
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "u-1",
        name: "Bob",
        email: "bob@example.com",
      } as IUser);

      const useCase = new RequestPasswordResetUseCase(mockUserRepo, mockOtpRepo, mockEmailService, hasher);
      const res = await useCase.execute("bob@example.com");

      expect(res.success).toBe(true);
      expect(mockEmailService.sendOtp).toHaveBeenCalledTimes(1);
    });
  });

  describe("VerifyResetOtpUseCase", () => {
    it("should verify reset code and return a signed reset token", async () => {
      const code = "654321";
      const codeHash = await bcrypt.hash(code, 10);
      vi.mocked(mockOtpRepo.findValid).mockResolvedValue({
        id: "otp-reset-1",
        email: "bob@example.com",
        codeHash,
      } as IOtp);

      const useCase = new VerifyResetOtpUseCase(mockOtpRepo, mockTokenService, hasher);
      const res = await useCase.execute("bob@example.com", code);

      expect(res.success).toBe(true);
      expect(res.resetToken).toBe("jwt-token-xyz");
    });
  });

  describe("ResetPasswordUseCase", () => {
    it("should update user password given a valid resetToken", async () => {
      vi.mocked(mockTokenService.verifyAccessToken).mockReturnValue({
        sub: "bob@example.com",
        email: "bob@example.com",
      });
      vi.mocked(mockUserRepo.findByEmail).mockResolvedValue({
        id: "u-1",
        email: "bob@example.com",
      } as IUser);

      const useCase = new ResetPasswordUseCase(mockUserRepo, mockOtpRepo, mockTokenService, hasher);
      const res = await useCase.execute({
        email: "bob@example.com",
        password: "brandNewPassword123",
        resetToken: "jwt-token-xyz",
      });

      expect(res.success).toBe(true);
      expect(mockUserRepo.updatePassword).toHaveBeenCalledTimes(1);
    });
  });
});
