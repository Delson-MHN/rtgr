import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEstablishmentDto } from './dto';

@Injectable()
export class EstablishmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(ownerId: string, dto: CreateEstablishmentDto) {
    // Verify category exists
    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) {
      throw new NotFoundException('Catégorie non trouvée.');
    }

    // Check for unique name
    const existing = await this.prisma.establishment.findUnique({
      where: { name: dto.name },
    });
    if (existing) {
      throw new ConflictException('Un établissement avec ce nom existe déjà.');
    }

    return this.prisma.establishment.create({
      data: {
        ...dto,
        ownerId,
      },
      include: {
        owner: { select: { id: true, phoneNumber: true, name: true } },
        category: true,
      },
    });
  }

  async findAll() {
    return this.prisma.establishment.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { id: true, phoneNumber: true, name: true } },
        category: true,
      },
    });
  }

  async findById(id: string) {
    const establishment = await this.prisma.establishment.findUnique({
      where: { id },
      include: {
        owner: { select: { id: true, phoneNumber: true, name: true } },
        category: true,
      },
    });

    if (!establishment) {
      throw new NotFoundException('Établissement non trouvé.');
    }

    return establishment;
  }

  async findByOwner(ownerId: string) {
    return this.prisma.establishment.findMany({
      where: { ownerId },
      include: { category: true },
    });
  }

  async delete(id: string, ownerId: string) {
    const establishment = await this.prisma.establishment.findUnique({
      where: { id },
    });

    if (!establishment) {
      throw new NotFoundException('Établissement non trouvé.');
    }

    if (establishment.ownerId !== ownerId) {
      throw new NotFoundException('Établissement non trouvé.');
    }

    await this.prisma.establishment.delete({ where: { id } });
    return { message: 'Établissement supprimé avec succès.' };
  }
}
