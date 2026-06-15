import { Controller, Get, Post, Delete, Body, Param, UseGuards, Request } from '@nestjs/common';
import { EstablishmentsService } from './establishments.service';
import { CreateEstablishmentDto } from './dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Controller('establishments')
export class EstablishmentsController {
  constructor(private readonly establishmentsService: EstablishmentsService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  async create(@Request() req: any, @Body() dto: CreateEstablishmentDto) {
    return this.establishmentsService.create(req.user.id, dto);
  }

  @Get()
  async findAll() {
    return this.establishmentsService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.establishmentsService.findById(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my/shops')
  async findMyShops(@Request() req: any) {
    return this.establishmentsService.findByOwner(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  async remove(@Request() req: any, @Param('id') id: string) {
    return this.establishmentsService.delete(id, req.user.id);
  }
}
