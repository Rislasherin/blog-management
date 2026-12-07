import { randomBytes } from "node:crypto";
import type { IUserRepository } from "../../../../domain/repositories/IUserRepository.js";
import { HttpStatus } from "../../../../domain/enums/HttpStatus.enum.js";
import { AppError } from "../../../../domain/errors/AppError.js";
import type { ITokenService } from "../../../interfaces/ITokenService.js";
import type { IPasswordHasher } from "../../../interfaces/IPasswordHasher.js";
import type { LoginDTO } from "../../../dtos/auth.dto.js";
import type { ILoginUseCase, LoginResponseDTO } from "../interfaces/ILoginUseCase.js";

const DUMMY_HASH_ROUNDS = 12;

export class LoginUseCase implements ILoginUseCase {
  private dummyHashPromise: Promise<string> | null = null;

  constructor(
    private readonly userRepository: IUserRepository,
    private readonly tokenService: ITokenService,
    private readonly passwordHasher: IPasswordHasher
  ) {}

  private getDummyHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      const dummySecret = randomBytes(32).toString("hex");
      this.dummyHashPromise = Promise.resolve(
        this.passwordHasher.hash(dummySecret, DUMMY_HASH_ROUNDS)
      ).catch((error: unknown) => {
        this.dummyHashPromise = null;
        throw error;
      });
    }
    return this.dummyHashPromise;
  }

  async execute(dto: LoginDTO): Promise<LoginResponseDTO> {
    const email = (dto.email || "").toLowerCase().trim();
    const password = dto.password || "";

    if (!email || !password) {
      throw new AppError(HttpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    const user = await this.userRepository.findByEmail(email);
    if (!user || !user.password) {
      // Execute dummy compare to prevent timing-based user enumeration
      const dummyHash = await this.getDummyHash();
      await this.passwordHasher.compare(password, dummyHash);
      throw new AppError(HttpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    const isValid = await this.passwordHasher.compare(password, user.password);
    if (!isValid) {
      throw new AppError(HttpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    const userId = (user.id || user._id)?.toString() ?? "";
    const accessToken = this.tokenService.generateAccessToken({
      sub: userId,
      email: user.email,
    });

    return {
      user: {
        id: userId,
        name: user.name,
        email: user.email,
      },
      accessToken,
    };
  }
}

export default LoginUseCase;
