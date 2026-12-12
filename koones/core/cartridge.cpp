#include "nes.h"

namespace nes {

// ------------------------------------------------------------- Mapper 0: NROM
class Mapper0 : public Mapper {
public:
    using Mapper::Mapper;
    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x8000) return prg_[(addr - 0x8000) % prg_.size()];
        if (addr >= 0x6000) return prgRam_[addr - 0x6000];
        return 0;
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) prgRam_[addr - 0x6000] = v;
    }
    uint8_t ppuRead(uint16_t addr) override { return chr_[addr & 0x1FFF]; }
};

// ------------------------------------------------------------- Mapper 1: MMC1
class Mapper1 : public Mapper {
public:
    Mapper1(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x4000);
    }
    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;
        int bank;
        int prgMode = (control_ >> 2) & 3;
        if (prgMode <= 1) {
            bank = (prgBank_ & 0x0E) + ((addr >> 14) & 1);   // 32KB mode
        } else if (prgMode == 2) {
            bank = (addr < 0xC000) ? 0 : prgBank_;
        } else {
            bank = (addr < 0xC000) ? prgBank_ : prgBanks_ - 1;
        }
        return prg_[((bank % prgBanks_) * 0x4000) + (addr & 0x3FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0x8000) return;
        if (v & 0x80) {
            shift_ = 0x10;
            control_ |= 0x0C;
            return;
        }
        bool full = shift_ & 1;
        shift_ = (shift_ >> 1) | ((v & 1) << 4);
        if (!full) return;
        uint8_t d = shift_;
        shift_ = 0x10;
        switch ((addr >> 13) & 3) {
        case 0:
            control_ = d;
            switch (d & 3) {
            case 0: mirroring_ = Mirroring::SingleLow; break;
            case 1: mirroring_ = Mirroring::SingleHigh; break;
            case 2: mirroring_ = Mirroring::Vertical; break;
            case 3: mirroring_ = Mirroring::Horizontal; break;
            }
            break;
        case 1: chrBank0_ = d; break;
        case 2: chrBank1_ = d; break;
        case 3: prgBank_ = d & 0x0F; break;
        }
    }
    uint8_t ppuRead(uint16_t addr) override { return chr_[chrAddr(addr)]; }
    void ppuWrite(uint16_t addr, uint8_t v) override { if (chrRam_) chr_[chrAddr(addr)] = v; }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back(shift_); b.push_back(control_); b.push_back(chrBank0_);
        b.push_back(chrBank1_); b.push_back(prgBank_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        shift_ = stRd8(p); control_ = stRd8(p); chrBank0_ = stRd8(p);
        chrBank1_ = stRd8(p); prgBank_ = stRd8(p);
    }
private:
    size_t chrAddr(uint16_t addr) {
        size_t banks4k = chr_.size() / 0x1000;
        size_t a;
        if (control_ & 0x10) {
            int bank = (addr < 0x1000) ? chrBank0_ : chrBank1_;
            a = (bank % banks4k) * 0x1000 + (addr & 0x0FFF);
        } else {
            a = ((chrBank0_ & 0x1E) % banks4k) * 0x1000 + (addr & 0x1FFF);
        }
        return a % chr_.size();
    }
    uint8_t shift_ = 0x10;
    uint8_t control_ = 0x0C;
    uint8_t chrBank0_ = 0, chrBank1_ = 0, prgBank_ = 0;
    int prgBanks_;
};

// ------------------------------------------------------------ Mapper 2: UxROM
class Mapper2 : public Mapper {
public:
    Mapper2(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x4000);
    }
    uint8_t cpuRead(uint16_t addr) override {
        if (addr < 0x8000) {
            if (addr >= 0x6000) return prgRam_[addr - 0x6000];
            return 0;
        }
        int bank = (addr < 0xC000) ? bank_ : prgBanks_ - 1;
        return prg_[(bank % prgBanks_) * 0x4000 + (addr & 0x3FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x8000) bank_ = v;
        else if (addr >= 0x6000) prgRam_[addr - 0x6000] = v;
    }
    uint8_t ppuRead(uint16_t addr) override { return chr_[addr & 0x1FFF]; }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)bank_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        bank_ = stRd8(p);
    }
private:
    int bank_ = 0, prgBanks_;
};

// ------------------------------------------------------------ Mapper 3: CNROM
class Mapper3 : public Mapper {
public:
    using Mapper::Mapper;
    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x8000) return prg_[(addr - 0x8000) % prg_.size()];
        return 0;
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        // no mask: oversize CNROM (e.g. Convoy no Nazo, 64KB CHR) uses more than 2 bits
        if (addr >= 0x8000) bank_ = v % (int)(chr_.size() / 0x2000);
    }
    uint8_t ppuRead(uint16_t addr) override {
        return chr_[(size_t)bank_ * 0x2000 + (addr & 0x1FFF)];
    }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        stWr32(b, (uint32_t)bank_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        bank_ = (int)stRd32(p);
    }
private:
    int bank_ = 0;
};

// ------------------------------------------------------------- Mapper 4: MMC3
class Mapper4 : public Mapper {
public:
    Mapper4(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks8k_ = (int)(prg_.size() / 0x2000);
        fourScreen_ = (m == Mirroring::FourScreen);
    }
    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;
        int slot = (addr - 0x8000) / 0x2000;   // 0..3
        int bank;
        bool swap = bankSelect_ & 0x40;
        switch (slot) {
        case 0: bank = swap ? prgBanks8k_ - 2 : regs_[6]; break;
        case 1: bank = regs_[7]; break;
        case 2: bank = swap ? regs_[6] : prgBanks8k_ - 2; break;
        default: bank = prgBanks8k_ - 1; break;
        }
        return prg_[(bank % prgBanks8k_) * 0x2000 + (addr & 0x1FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0x8000) return;
        bool even = !(addr & 1);
        if (addr < 0xA000) {
            if (even) bankSelect_ = v;
            else regs_[bankSelect_ & 7] = v;
        } else if (addr < 0xC000) {
            if (even) {
                if (!fourScreen_) mirroring_ = (v & 1) ? Mirroring::Horizontal : Mirroring::Vertical;
            }
            // odd: PRG RAM protect (ignored)
        } else if (addr < 0xE000) {
            if (even) irqLatch_ = v;
            else irqCounter_ = 0;   // reload on next clock
        } else {
            if (even) { irqEnabled_ = false; irqPending_ = false; }
            else irqEnabled_ = true;
        }
    }
    uint8_t ppuRead(uint16_t addr) override { return chr_[chrAddr(addr)]; }
    void ppuWrite(uint16_t addr, uint8_t v) override { if (chrRam_) chr_[chrAddr(addr)] = v; }
    void scanline() override {
        if (irqCounter_ == 0) irqCounter_ = irqLatch_;
        else irqCounter_--;
        if (irqCounter_ == 0 && irqEnabled_) irqPending_ = true;
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back(bankSelect_);
        b.insert(b.end(), regs_, regs_ + 8);
        b.push_back(irqLatch_); b.push_back(irqCounter_);
        b.push_back(irqEnabled_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        bankSelect_ = stRd8(p);
        memcpy(regs_, p, 8); p += 8;
        irqLatch_ = stRd8(p); irqCounter_ = stRd8(p);
        irqEnabled_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
    }
private:
    size_t chrAddr(uint16_t addr) {
        bool invert = bankSelect_ & 0x80;
        uint16_t a = invert ? (addr ^ 0x1000) : addr;
        size_t banks1k = chr_.size() / 0x400;
        int bank;
        if (a < 0x800) bank = (regs_[0] & 0xFE) + ((a >> 10) & 1);
        else if (a < 0x1000) bank = (regs_[1] & 0xFE) + ((a >> 10) & 1);
        else bank = regs_[2 + ((a - 0x1000) >> 10)];
        return ((size_t)(bank % banks1k)) * 0x400 + (a & 0x3FF);
    }
    uint8_t bankSelect_ = 0;
    uint8_t regs_[8] = {};
    int prgBanks8k_;
    bool fourScreen_ = false;
    uint8_t irqLatch_ = 0, irqCounter_ = 0;
    bool irqEnabled_ = false, irqPending_ = false;
};

// ------------------------------------------------------------- Mapper 9: MMC2
// Mike Tyson's Punch-Out!!. Each pattern table has two 4 KB CHR banks selected
// by the $FD/$FE tiles. The latch changes after the pattern fetch.
class Mapper9 : public Mapper {
public:
    Mapper9(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks8_ = (int)(prg_.size() / 0x2000);
        if (prgBanks8_ < 1) prgBanks8_ = 1;
        chrBanks4_ = (int)(chr_.size() / 0x1000);
        if (chrBanks4_ < 1) chrBanks4_ = 1;
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xA000) bank = prgBank_;
        else if (addr < 0xC000) bank = prgBanks8_ - 3;
        else if (addr < 0xE000) bank = prgBanks8_ - 2;
        else bank = prgBanks8_ - 1;
        return prg_[((size_t)(bank % prgBanks8_)) * 0x2000 + (addr & 0x1FFF)];
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0xA000) return;
        switch (addr & 0xF000) {
        case 0xA000: prgBank_ = v & 0x0F; break;
        case 0xB000: chrBank_[0][0] = v & 0x1F; break;   // $FD at $0000
        case 0xC000: chrBank_[0][1] = v & 0x1F; break;   // $FE at $0000
        case 0xD000: chrBank_[1][0] = v & 0x1F; break;   // $FD at $1000
        case 0xE000: chrBank_[1][1] = v & 0x1F; break;   // $FE at $1000
        case 0xF000: mirroring_ = (v & 1) ? Mirroring::Horizontal : Mirroring::Vertical; break;
        default: break;
        }
    }

    uint8_t ppuRead(uint16_t addr) override {
        uint16_t chrAddr = addr & 0x1FFF;
        int table = (chrAddr >> 12) & 1;
        int latch = chrLatch_[table];
        uint8_t value = chr_[
            ((size_t)(chrBank_[table][latch] % chrBanks4_)) * 0x1000 + (chrAddr & 0x0FFF)
        ];

        // The latch is updated after the pattern byte is fetched.
        if (table == 0) {
            if (chrAddr == 0x0FD8) chrLatch_[0] = 0;
            else if (chrAddr == 0x0FE8) chrLatch_[0] = 1;
        } else {
            if (chrAddr >= 0x1FD8 && chrAddr <= 0x1FDF) chrLatch_[1] = 0;
            else if (chrAddr >= 0x1FE8 && chrAddr <= 0x1FEF) chrLatch_[1] = 1;
        }
        return value;
    }

    void ppuWrite(uint16_t addr, uint8_t v) override {
        if (chrRam_) chr_[addr & 0x1FFF] = v;
    }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back(prgBank_);
        b.push_back(chrBank_[0][0]); b.push_back(chrBank_[0][1]);
        b.push_back(chrBank_[1][0]); b.push_back(chrBank_[1][1]);
        b.push_back(chrLatch_[0]); b.push_back(chrLatch_[1]);
    }

    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        prgBank_ = stRd8(p);
        chrBank_[0][0] = stRd8(p); chrBank_[0][1] = stRd8(p);
        chrBank_[1][0] = stRd8(p); chrBank_[1][1] = stRd8(p);
        chrLatch_[0] = stRd8(p); chrLatch_[1] = stRd8(p);
    }

private:
    int prgBanks8_ = 1, chrBanks4_ = 1;
    uint8_t prgBank_ = 0;
    uint8_t chrBank_[2][2] = {{0, 0}, {0, 0}};
    uint8_t chrLatch_[2] = {0, 0};
};

// ------------------------------------------------------------- Mapper 7: AxROM
class Mapper7 : public Mapper {
public:
    using Mapper::Mapper;
    uint8_t cpuRead(uint16_t addr) override {
        if (addr < 0x8000) return 0;
        int banks = (int)(prg_.size() / 0x8000);
        if (banks < 1) banks = 1;
        int bank = bank_ % banks;
        return prg_[(size_t)bank * 0x8000 + (addr & 0x7FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr < 0x8000) return;
        bank_ = v & 0x0F;
        mirroring_ = (v & 0x10) ? Mirroring::SingleHigh : Mirroring::SingleLow;
    }
    uint8_t ppuRead(uint16_t addr) override { return chr_[addr & 0x1FFF]; }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)bank_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        bank_ = stRd8(p);
    }
private:
    int bank_ = 0;
};

// -------------------------------------------------------- Mapper 71: Camerica
class Mapper71 : public Mapper {
public:
    Mapper71(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x4000);
        if (prgBanks_ < 1) prgBanks_ = 1;
    }
    uint8_t cpuRead(uint16_t addr) override {
        if (addr < 0x8000) return 0;
        int bank = (addr < 0xC000) ? bank_ : prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x4000 + (addr & 0x3FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr < 0x8000) return;
        if ((addr & 0xF000) == 0x9000) {
            mirroring_ = (v & 0x10) ? Mirroring::SingleHigh : Mirroring::SingleLow;
        } else {
            bank_ = v;
        }
    }
    uint8_t ppuRead(uint16_t addr) override { return chr_[addr & 0x1FFF]; }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)bank_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        bank_ = stRd8(p);
    }
private:
    int bank_ = 0, prgBanks_ = 1;
};

// ------------------------------------------------------ Mapper 148: GNROM-ish
class Mapper148 : public Mapper {
public:
    using Mapper::Mapper;
    uint8_t cpuRead(uint16_t addr) override {
        if (addr < 0x8000) return 0;
        int banks = (int)(prg_.size() / 0x8000);
        if (banks < 1) banks = 1;
        int bank = prgBank_ % banks;
        return prg_[(size_t)bank * 0x8000 + (addr & 0x7FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr < 0x8000) return;
        // Mapper 79/148 latch: .... PCCC -> PRG bit 3, CHR bits 0-2.
        // Tengen's board works without bus conflicts; do not AND with the ROM.
        prgBank_ = (v >> 3) & 0x03;
        chrBank_ = v & 0x07;
    }
    uint8_t ppuRead(uint16_t addr) override {
        int banks = (int)(chr_.size() / 0x2000);
        if (banks < 1) banks = 1;
        int bank = chrBank_ % banks;
        return chr_[(size_t)bank * 0x2000 + (addr & 0x1FFF)];
    }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)prgBank_);
        b.push_back((uint8_t)chrBank_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        prgBank_ = stRd8(p);
        chrBank_ = stRd8(p);
    }
private:
    int prgBank_ = 0, chrBank_ = 0;
};

// --------------------------------------------------- Mapper 32: Irem G-101
class Mapper32 : public Mapper {
public:
    Mapper32(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks_ = (int)(chr_.size() / 0x400);
        if (chrBanks_ < 1) chrBanks_ = 1;
    }
    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xA000) bank = prgMode_ ? prgBanks_ - 2 : prgBank0_;
        else if (addr < 0xC000) bank = prgBank1_;
        else if (addr < 0xE000) bank = prgMode_ ? prgBank0_ : prgBanks_ - 2;
        else bank = prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x2000 + (addr & 0x1FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0x8000) return;
        switch (addr & 0xF000) {
        case 0x8000: prgBank0_ = v & 0x1F; break;
        case 0x9000:
            mirroring_ = (v & 1) ? Mirroring::Horizontal : Mirroring::Vertical;
            prgMode_ = v & 2;
            break;
        case 0xA000: prgBank1_ = v & 0x1F; break;
        case 0xB000: chrBank_[addr & 7] = v; break;
        default: break;
        }
    }
    uint8_t ppuRead(uint16_t addr) override {
        int slot = (addr >> 10) & 7;
        int bank = chrBank_[slot] % chrBanks_;
        return chr_[(size_t)bank * 0x400 + (addr & 0x3FF)];
    }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)prgBank0_);
        b.push_back((uint8_t)prgBank1_);
        b.push_back((uint8_t)prgMode_);
        b.insert(b.end(), chrBank_, chrBank_ + 8);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        prgBank0_ = stRd8(p);
        prgBank1_ = stRd8(p);
        prgMode_ = stRd8(p);
        memcpy(chrBank_, p, 8); p += 8;
    }
private:
    int prgBanks_ = 1, chrBanks_ = 1;
    int prgBank0_ = 0, prgBank1_ = 1;
    int prgMode_ = 0;
    uint8_t chrBank_[8] = {};
};

// ------------------------------------------------------- Mapper 48: TC0690
class Mapper48 : public Mapper {
public:
    Mapper48(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks1_ = (int)(chr_.size() / 0x400);
        if (chrBanks1_ < 1) chrBanks1_ = 1;
        chrBanks2_ = (int)(chr_.size() / 0x800);
        if (chrBanks2_ < 1) chrBanks2_ = 1;
    }
    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xA000) bank = prgReg_[0];
        else if (addr < 0xC000) bank = prgReg_[1];
        else if (addr < 0xE000) bank = prgBanks_ - 2;
        else bank = prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x2000 + (addr & 0x1FFF)];
    }
    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0x8000) return;
        switch (addr & 0xE003) {
        case 0x8000: prgReg_[0] = v; break;
        case 0x8001: prgReg_[1] = v; break;
        case 0x8002: chrReg_[0] = v; break;
        case 0x8003: chrReg_[1] = v; break;
        case 0xA000: chrReg_[2] = v; break;
        case 0xA001: chrReg_[3] = v; break;
        case 0xA002: chrReg_[4] = v; break;
        case 0xA003: chrReg_[5] = v; break;
        case 0xC000: irqLatch_ = (uint8_t)(v ^ 0xFF); irqCounter_ = 0; break;
        case 0xC001: irqCounter_ = 0; break;
        case 0xC002: irqEnabled_ = true; break;
        case 0xC003: irqEnabled_ = false; irqPending_ = false; break;
        case 0xE000: mirroring_ = (v & 0x40) ? Mirroring::Horizontal : Mirroring::Vertical; break;
        default: break;
        }
    }
    uint8_t ppuRead(uint16_t addr) override {
        uint16_t a = addr & 0x1FFF;
        if (a < 0x0800) {
            return chr_[(size_t)(chrReg_[0] % chrBanks2_) * 0x800 + (a & 0x7FF)];
        }
        if (a < 0x1000) {
            return chr_[(size_t)(chrReg_[1] % chrBanks2_) * 0x800 + (a & 0x7FF)];
        }
        int slot = 2 + ((a - 0x1000) >> 10);
        return chr_[(size_t)(chrReg_[slot] % chrBanks1_) * 0x400 + (a & 0x3FF)];
    }
    void scanline() override {
        if (irqCounter_ == 0) irqCounter_ = irqLatch_;
        else irqCounter_--;
        if (irqCounter_ == 0 && irqEnabled_) irqPending_ = true;
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }
    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.insert(b.end(), prgReg_, prgReg_ + 2);
        b.insert(b.end(), chrReg_, chrReg_ + 6);
        b.push_back(irqLatch_); b.push_back(irqCounter_);
        b.push_back(irqEnabled_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        memcpy(prgReg_, p, 2); p += 2;
        memcpy(chrReg_, p, 6); p += 6;
        irqLatch_ = stRd8(p); irqCounter_ = stRd8(p);
        irqEnabled_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
    }
private:
    int prgBanks_ = 1, chrBanks1_ = 1, chrBanks2_ = 1;
    uint8_t prgReg_[2] = {0, 1};
    uint8_t chrReg_[6] = {};
    uint8_t irqLatch_ = 0, irqCounter_ = 0;
    bool irqEnabled_ = false, irqPending_ = false;
};

// ------------------------------------------------- Mapper 18: Jaleco SS88006
class Mapper18 : public Mapper {
public:
    Mapper18(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks_ = (int)(chr_.size() / 0x400);
        if (chrBanks_ < 1) chrBanks_ = 1;
        prgBank_[0] = 0; prgBank_[1] = 1; prgBank_[2] = prgBanks_ - 2;
        if (prgBank_[2] < 0) prgBank_[2] = 0;
        ramEnable_ = true; ramWrite_ = true;
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return ramEnable_ ? prgRam_[addr - 0x6000] : 0;
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xA000) bank = prgBank_[0];
        else if (addr < 0xC000) bank = prgBank_[1];
        else if (addr < 0xE000) bank = prgBank_[2];
        else bank = prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x2000 + (addr & 0x1FFF)];
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) {
            if (ramEnable_ && ramWrite_) prgRam_[addr - 0x6000] = v;
            return;
        }
        if (addr < 0x8000) return;
        int off = addr & 3;
        switch (addr & 0xF000) {
        case 0x8000:
            if (off == 0) prgBank_[0] = (prgBank_[0] & 0x30) | (v & 0x0F);
            else if (off == 1) prgBank_[0] = (prgBank_[0] & 0x0F) | ((v & 3) << 4);
            else if (off == 2) prgBank_[1] = (prgBank_[1] & 0x30) | (v & 0x0F);
            else prgBank_[1] = (prgBank_[1] & 0x0F) | ((v & 3) << 4);
            break;
        case 0x9000:
            if (off == 0) prgBank_[2] = (prgBank_[2] & 0x30) | (v & 0x0F);
            else if (off == 1) prgBank_[2] = (prgBank_[2] & 0x0F) | ((v & 3) << 4);
            // FCEUX keeps the 8KB WRAM always available for mapper 18;
            // Pizza Pop stores its state there.
            break;
        case 0xA000: writeChr(0, off, v); break;
        case 0xB000: writeChr(2, off, v); break;
        case 0xC000: writeChr(4, off, v); break;
        case 0xD000: writeChr(6, off, v); break;
        case 0xE000:
            irqReload_ = (irqReload_ & ~(0x0F << (off * 4))) | ((v & 0x0F) << (off * 4));
            break;
        case 0xF000:
            if (off == 0) { irqCounter_ = irqReload_; irqPending_ = false; }
            else if (off == 1) {
                irqEnabled_ = v & 1;
                irqMask_ = 0xFFFF;
                irqPending_ = false;
            } else if (off == 2) {
                switch (v & 3) {
                case 0: mirroring_ = Mirroring::Horizontal; break;
                case 1: mirroring_ = Mirroring::Vertical; break;
                case 2: mirroring_ = Mirroring::SingleLow; break;
                default: mirroring_ = Mirroring::SingleHigh; break;
                }
            }
            break;
        default: break;
        }
    }

    uint8_t ppuRead(uint16_t addr) override {
        int slot = (addr >> 10) & 7;
        int bank = chrBank_[slot] % chrBanks_;
        return chr_[(size_t)bank * 0x400 + (addr & 0x3FF)];
    }

    void cpuCycle() override {
        if (!irqEnabled_) return;
        uint16_t low = irqCounter_ & irqMask_;
        if (low == 0) {
            irqCounter_ = (irqCounter_ & ~irqMask_) | irqMask_;
            irqPending_ = true;
        } else {
            irqCounter_ = (irqCounter_ & ~irqMask_) | ((low - 1) & irqMask_);
        }
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        for (int i = 0; i < 3; i++) b.push_back((uint8_t)prgBank_[i]);
        for (int i = 0; i < 8; i++) b.push_back((uint8_t)chrBank_[i]);
        b.push_back((uint8_t)ramEnable_); b.push_back((uint8_t)ramWrite_);
        stWr16(b, irqReload_); stWr16(b, irqCounter_);
        b.push_back(irqEnabled_); stWr16(b, irqMask_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        for (int i = 0; i < 3; i++) prgBank_[i] = stRd8(p);
        for (int i = 0; i < 8; i++) chrBank_[i] = stRd8(p);
        ramEnable_ = stRd8(p) != 0; ramWrite_ = stRd8(p) != 0;
        irqReload_ = stRd16(p); irqCounter_ = stRd16(p);
        irqEnabled_ = stRd8(p) != 0; irqMask_ = stRd16(p); irqPending_ = stRd8(p) != 0;
    }

private:
    void writeChr(int base, int off, uint8_t v) {
        int bank = base + (off >> 1);
        if (off & 1) chrBank_[bank] = (uint8_t)((chrBank_[bank] & 0x0F) | ((v & 0x0F) << 4));
        else chrBank_[bank] = (uint8_t)((chrBank_[bank] & 0xF0) | (v & 0x0F));
    }

    int prgBanks_ = 1, chrBanks_ = 1;
    int prgBank_[3] = {0, 1, 2};
    uint8_t chrBank_[8] = {};
    bool ramEnable_ = true, ramWrite_ = true;
    uint16_t irqReload_ = 0, irqCounter_ = 0, irqMask_ = 0xFFFF;
    bool irqEnabled_ = false, irqPending_ = false;
};

// ------------------------------------------------------ Mapper 19: Namco 163
class Mapper19 : public Mapper {
public:
    Mapper19(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks_ = (int)(chr_.size() / 0x400);
        if (chrBanks_ < 1) chrBanks_ = 1;
        prgBank_[0] = 0; prgBank_[1] = 1; prgBank_[2] = 2;
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x5000 && addr < 0x5800) return (uint8_t)irqCounter_;
        if (addr >= 0x5800 && addr < 0x6000) return (uint8_t)((irqCounter_ >> 8) & 0x7F);
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xA000) bank = prgBank_[0];
        else if (addr < 0xC000) bank = prgBank_[1];
        else if (addr < 0xE000) bank = prgBank_[2];
        else bank = prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x2000 + (addr & 0x1FFF)];
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x4800 && addr < 0x5000) return;   // internal audio/save RAM port
        if (addr >= 0x5000 && addr < 0x5800) {
            irqCounter_ = (uint16_t)((irqCounter_ & 0x7F00) | v);
            irqPending_ = false;
            return;
        }
        if (addr >= 0x5800 && addr < 0x6000) {
            irqCounter_ = (uint16_t)((irqCounter_ & 0x00FF) | ((v & 0x7F) << 8));
            irqEnabled_ = v & 0x80;
            irqPending_ = false;
            return;
        }
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0x8000) return;

        if (addr < 0xC000) {
            int slot = (addr >> 11) & 7;
            chrBank_[slot] = v;
        } else if (addr < 0xC800) {
            // $C000-$C7FF: nametable/CHR bank; ignored for CIRAM games
        } else if (addr < 0xE000) {
            // $C800-$DFFF: remaining nametable banks
        } else if (addr < 0xE800) {
            prgBank_[0] = v & 0x0F;
        } else if (addr < 0xF000) {
            prgBank_[1] = v & 0x0F;
        } else if (addr < 0xF800) {
            prgBank_[2] = v & 0x0F;
        }
        // $F800-$FFFF: PRG RAM protect / chip RAM address; writes stay enabled.
    }

    uint8_t ppuRead(uint16_t addr) override {
        int slot = (addr >> 10) & 7;
        int bank = chrBank_[slot] % chrBanks_;
        return chr_[(size_t)bank * 0x400 + (addr & 0x3FF)];
    }
    void ppuWrite(uint16_t addr, uint8_t v) override {
        if (chrRam_) chr_[addr & 0x1FFF] = v;
    }

    void cpuCycle() override {
        if (!irqEnabled_ || irqPending_) return;
        if (irqCounter_ >= 0x7FFF) {
            irqPending_ = true;
            irqEnabled_ = false;
        } else {
            irqCounter_++;
        }
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        for (int i = 0; i < 3; i++) b.push_back((uint8_t)prgBank_[i]);
        for (int i = 0; i < 8; i++) b.push_back((uint8_t)chrBank_[i]);
        stWr16(b, irqCounter_);
        b.push_back(irqEnabled_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        for (int i = 0; i < 3; i++) prgBank_[i] = stRd8(p);
        for (int i = 0; i < 8; i++) chrBank_[i] = stRd8(p);
        irqCounter_ = stRd16(p);
        irqEnabled_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
    }

private:
    int prgBanks_ = 1, chrBanks_ = 1;
    int prgBank_[3] = {0, 1, 2};
    uint8_t chrBank_[8] = {};
    uint16_t irqCounter_ = 0;
    bool irqEnabled_ = false, irqPending_ = false;
};

// ---------------------------------------------------- Mapper 69: Sunsoft FME-7
class Mapper69 : public Mapper {
public:
    Mapper69(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks_ = (int)(chr_.size() / 0x400);
        if (chrBanks_ < 1) chrBanks_ = 1;
        prgBank_[0] = 0; prgBank_[1] = 1; prgBank_[2] = 2;
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) {
            if (ramMode_ && ramEnabled_) return prgRam_[addr - 0x6000];
            if (!ramMode_) {
                int bank = prgRamBank_ % prgBanks_;
                return prg_[(size_t)bank * 0x2000 + (addr & 0x1FFF)];
            }
            return 0;
        }
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xA000) bank = prgBank_[0];
        else if (addr < 0xC000) bank = prgBank_[1];
        else if (addr < 0xE000) bank = prgBank_[2];
        else bank = prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x2000 + (addr & 0x1FFF)];
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) {
            if (ramMode_ && ramEnabled_) prgRam_[addr - 0x6000] = v;
            return;
        }
        if (addr < 0x8000) return;
        if (addr < 0xA000) { command_ = v & 0x0F; return; }
        if (addr < 0xC000) { writeCommand(v); return; }
        // $C000-$FFFF is 5B expansion-audio space; ignored.
    }

    uint8_t ppuRead(uint16_t addr) override {
        int slot = (addr >> 10) & 7;
        int bank = chrBank_[slot] % chrBanks_;
        return chr_[(size_t)bank * 0x400 + (addr & 0x3FF)];
    }
    void ppuWrite(uint16_t addr, uint8_t v) override {
        if (chrRam_) chr_[addr & 0x1FFF] = v;
    }

    void cpuCycle() override {
        if (!counterEnabled_) return;
        if (irqCounter_ == 0) {
            irqCounter_ = 0xFFFF;
            irqPending_ = true;
        } else {
            irqCounter_--;
        }
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back(command_);
        for (int i = 0; i < 8; i++) b.push_back(chrBank_[i]);
        for (int i = 0; i < 3; i++) b.push_back((uint8_t)prgBank_[i]);
        b.push_back((uint8_t)prgRamBank_); b.push_back(ramMode_); b.push_back(ramEnabled_);
        stWr16(b, irqCounter_);
        b.push_back(counterEnabled_); b.push_back(irqEnabled_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        command_ = stRd8(p);
        for (int i = 0; i < 8; i++) chrBank_[i] = stRd8(p);
        for (int i = 0; i < 3; i++) prgBank_[i] = stRd8(p);
        prgRamBank_ = stRd8(p); ramMode_ = stRd8(p) != 0; ramEnabled_ = stRd8(p) != 0;
        irqCounter_ = stRd16(p);
        counterEnabled_ = stRd8(p) != 0; irqEnabled_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
    }

private:
    void writeCommand(uint8_t v) {
        switch (command_) {
        case 0x0: case 0x1: case 0x2: case 0x3:
        case 0x4: case 0x5: case 0x6: case 0x7:
            chrBank_[command_] = v;
            break;
        case 0x8:
            ramEnabled_ = v & 0x80;
            ramMode_ = v & 0x40;
            prgRamBank_ = v & 0x3F;
            break;
        case 0x9: prgBank_[0] = v & 0x3F; break;
        case 0xA: prgBank_[1] = v & 0x3F; break;
        case 0xB: prgBank_[2] = v & 0x3F; break;
        case 0xC:
            switch (v & 3) {
            case 0: mirroring_ = Mirroring::Horizontal; break;
            case 1: mirroring_ = Mirroring::Vertical; break;
            case 2: mirroring_ = Mirroring::SingleLow; break;
            default: mirroring_ = Mirroring::SingleHigh; break;
            }
            break;
        case 0xD:
            counterEnabled_ = v & 0x80;
            irqEnabled_ = v & 1;
            irqPending_ = false;
            break;
        case 0xE: irqCounter_ = (uint16_t)((irqCounter_ & 0xFF00) | v); break;
        case 0xF: irqCounter_ = (uint16_t)((irqCounter_ & 0x00FF) | (v << 8)); break;
        default: break;
        }
    }

    int prgBanks_ = 1, chrBanks_ = 1;
    uint8_t command_ = 0;
    uint8_t chrBank_[8] = {};
    int prgBank_[3] = {0, 1, 2};
    int prgRamBank_ = 0;
    bool ramMode_ = false, ramEnabled_ = false;
    uint16_t irqCounter_ = 0;
    bool counterEnabled_ = false, irqEnabled_ = false, irqPending_ = false;
};

// ------------------------------------------------ Mapper 23/25: VRC2/VRC4
class MapperVRC : public Mapper {
public:
    MapperVRC(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery,
              int mapperNum)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks_ = (int)(chr_.size() / 0x400);
        if (chrBanks_ < 1) chrBanks_ = 1;
        // Mapper 23 uses A0/A2/A4/A5; mapper 25 uses A1/A3 (VRC4d)
        // and A0/A2 (VRC4b), normalized to a 2-bit register index.
        reg1mask_ = (mapperNum == 25) ? 0x0A : 0x15;
        reg2mask_ = (mapperNum == 25) ? 0x05 : 0x2A;
        wramEnable_ = (mapperNum == 25);
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) {
            if (wramEnable_) return prgRam_[addr - 0x6000];
            return (uint8_t)((addr >> 8) | (vrc2Latch_ & 1));
        }
        if (addr < 0x8000) return 0;
        int secondLast = prgBanks_ - 2;
        if (secondLast < 0) secondLast = 0;
        int bank;
        if (addr < 0xA000) bank = swapMode_ ? secondLast : prgBank0_;
        else if (addr < 0xC000) bank = prgBank1_;
        else if (addr < 0xE000) bank = swapMode_ ? prgBank0_ : secondLast;
        else bank = prgBanks_ - 1;
        return prg_[((size_t)(bank % prgBanks_)) * 0x2000 + (addr & 0x1FFF)];
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) {
            if (wramEnable_) prgRam_[addr - 0x6000] = v;
            else vrc2Latch_ = v & 1;
            return;
        }
        if (addr < 0x8000) return;

        uint16_t norm = (uint16_t)((addr & 0xF000)
            | ((addr & reg2mask_) ? 2 : 0)
            | ((addr & reg1mask_) ? 1 : 0));
        uint16_t group = norm & 0xF000;
        int reg = norm & 3;

        if (group == 0x8000) {
            prgBank0_ = v & 0x1F;
            return;
        }
        if (group == 0x9000) {
            if (reg < 2) {
                if (v != 0xFF) {
                    switch (v & 3) {
                    case 0: mirroring_ = Mirroring::Vertical; break;
                    case 1: mirroring_ = Mirroring::Horizontal; break;
                    case 2: mirroring_ = Mirroring::SingleLow; break;
                    default: mirroring_ = Mirroring::SingleHigh; break;
                    }
                }
            } else {
                swapMode_ = v & 2;
                wramEnable_ = true;
            }
            return;
        }
        if (group == 0xA000) {
            prgBank1_ = v & 0x1F;
            return;
        }
        if (group >= 0xB000 && group <= 0xE000) {
            writeChr(group, reg, v);
            return;
        }
        if (group == 0xF000) {
            writeIrq(reg, v);
        }
    }

    uint8_t ppuRead(uint16_t addr) override {
        int slot = (addr >> 10) & 7;
        int bank = chrBank_[slot] % chrBanks_;
        return chr_[(size_t)bank * 0x400 + (addr & 0x3FF)];
    }

    void cpuCycle() override {
        if (!irqEnabled_) return;
        if (irqMode_) {
            clockIrq();
        } else {
            irqPrescaler_ -= 3;
            if (irqPrescaler_ <= 0) {
                irqPrescaler_ += 341;
                clockIrq();
            }
        }
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)prgBank0_);
        b.push_back((uint8_t)prgBank1_);
        b.push_back((uint8_t)swapMode_);
        b.push_back((uint8_t)wramEnable_);
        b.push_back((uint8_t)vrc2Latch_);
        for (int i = 0; i < 8; i++) stWr16(b, chrBank_[i]);
        b.push_back(irqLatch_);
        stWr16(b, irqCounter_);
        stWr32(b, (uint32_t)irqPrescaler_);
        b.push_back(irqMode_); b.push_back(irqEnabled_);
        b.push_back(irqEnableAfterAck_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        prgBank0_ = stRd8(p);
        prgBank1_ = stRd8(p);
        swapMode_ = stRd8(p) != 0;
        wramEnable_ = stRd8(p) != 0;
        vrc2Latch_ = stRd8(p) & 1;
        for (int i = 0; i < 8; i++) chrBank_[i] = stRd16(p);
        irqLatch_ = stRd8(p);
        irqCounter_ = stRd16(p);
        irqPrescaler_ = (int)stRd32(p);
        irqMode_ = stRd8(p) != 0; irqEnabled_ = stRd8(p) != 0;
        irqEnableAfterAck_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
    }

private:
    void writeChr(uint16_t group, int reg, uint8_t v) {
        int base = (group == 0xB000) ? 0 : (group == 0xC000) ? 2
                 : (group == 0xD000) ? 4 : 6;
        int bank = base + (reg >> 1);
        bool high = reg & 1;
        if (high) chrBank_[bank] = (uint16_t)((v & 0x1F) << 4) | (chrBank_[bank] & 0x00F);
        else chrBank_[bank] = (uint16_t)(chrBank_[bank] & 0x1F0) | (v & 0x0F);
    }

    void writeIrq(int reg, uint8_t v) {
        if (reg == 0) {
            irqLatch_ = (uint8_t)((irqLatch_ & 0xF0) | (v & 0x0F));
        } else if (reg == 1) {
            irqLatch_ = (uint8_t)((irqLatch_ & 0x0F) | ((v & 0x0F) << 4));
        } else if (reg == 2) {
            irqMode_ = v & 4;
            irqEnabled_ = v & 2;
            irqEnableAfterAck_ = v & 1;
            irqPrescaler_ = 341;
            irqCounter_ = irqLatch_;
            irqPending_ = false;
        } else {
            irqEnabled_ = irqEnableAfterAck_;
            irqPending_ = false;
        }
    }

    void clockIrq() {
        irqCounter_++;
        if (irqCounter_ & 0x100) {
            irqCounter_ = irqLatch_;
            irqPending_ = true;
        }
    }

    int prgBanks_ = 1, chrBanks_ = 1;
    int prgBank0_ = 0, prgBank1_ = 0;
    uint16_t chrBank_[8] = {};
    bool swapMode_ = false, wramEnable_ = false;
    uint8_t vrc2Latch_ = 0;
    uint8_t irqLatch_ = 0;
    uint16_t irqCounter_ = 0;
    int irqPrescaler_ = 341;
    bool irqMode_ = false, irqEnabled_ = false, irqEnableAfterAck_ = false, irqPending_ = false;
    uint8_t reg1mask_ = 0, reg2mask_ = 0;
};

// ------------------------------------------------------------- Mapper 5: MMC5
class Mapper5 : public Mapper {
public:
    Mapper5(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m, bool battery)
        : Mapper(std::move(prg), std::move(chr), m, battery) {
        prgBanks_ = (int)(prg_.size() / 0x2000);
        if (prgBanks_ < 1) prgBanks_ = 1;
        chrBanks_ = (int)(chr_.size() / 0x400);
        if (chrBanks_ < 1) chrBanks_ = 1;
        prgReg_[0] = 0; prgReg_[1] = 1; prgReg_[2] = 2;
        prgReg_[3] = (uint8_t)((prgBanks_ - 1) & 0x3F);
        prgMode_ = 3;
        chrMode_ = 3;
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr == 0x5204) {
            uint8_t v = irqPending_ ? 0x80 : 0;
            irqPending_ = false;
            return v;
        }
        if (addr == 0x5205) return (uint8_t)(product_ & 0xFF);
        if (addr == 0x5206) return (uint8_t)(product_ >> 8);
        if (addr >= 0x5C00 && addr < 0x6000) return exram_[addr - 0x5C00];
        if (addr >= 0x6000 && addr < 0x8000) return prgRam_[addr - 0x6000];
        if (addr < 0x8000) return 0;

        int bank;
        int slot;
        switch (prgMode_) {
        case 0:
            bank = prgReg_[3] & 0x3C;
            slot = (addr >> 13) & 3;
            return prg_[(size_t)((bank + slot) % prgBanks_) * 0x2000 + (addr & 0x1FFF)];
        case 1:
            if (addr < 0xC000) {
                bank = prgReg_[1] & 0x3E;
                slot = (addr >> 13) & 1;
            } else {
                bank = prgReg_[3] & 0x3E;
                slot = ((addr - 0xC000) >> 13) & 1;
            }
            return prg_[(size_t)((bank + slot) % prgBanks_) * 0x2000 + (addr & 0x1FFF)];
        case 2:
            if (addr < 0xC000) {
                bank = prgReg_[1] & 0x3E;
                slot = (addr >> 13) & 1;
            } else if (addr < 0xE000) {
                bank = prgReg_[2];
                slot = 0;
            } else {
                bank = prgReg_[3];
                slot = 0;
            }
            return prg_[(size_t)((bank + slot) % prgBanks_) * 0x2000 + (addr & 0x1FFF)];
        default:
            bank = prgReg_[(addr >> 13) & 3];
            return prg_[(size_t)(bank % prgBanks_) * 0x2000 + (addr & 0x1FFF)];
        }
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x5000 && addr <= 0x5015) return;
        if (addr >= 0x5C00 && addr < 0x6000) { exram_[addr - 0x5C00] = v; return; }
        if (addr >= 0x6000 && addr < 0x8000) { prgRam_[addr - 0x6000] = v; return; }

        switch (addr) {
        case 0x5100: prgMode_ = v & 3; break;
        case 0x5101: chrMode_ = v & 3; break;
        case 0x5102: case 0x5103: break;
        case 0x5104: exramMode_ = v & 3; break;
        case 0x5105: ntMap_ = v; updateMirroring(); break;
        case 0x5106: fillTile_ = v; break;
        case 0x5107: fillColor_ = v & 3; break;
        case 0x5113: break;
        case 0x5114: case 0x5115: case 0x5116: case 0x5117:
            prgReg_[addr - 0x5114] = v & 0x3F;
            break;
        case 0x5130: chrUpper_ = v & 3; break;
        case 0x5203: irqCompare_ = v; break;
        case 0x5204: irqEnabled_ = v & 0x80; irqPending_ = false; break;
        case 0x5205: mulA_ = v; product_ = (uint16_t)mulA_ * mulB_; break;
        case 0x5206: mulB_ = v; product_ = (uint16_t)mulA_ * mulB_; break;
        default:
            if (addr >= 0x5120 && addr <= 0x512B) {
                chrReg_[addr - 0x5120] = v;
            }
            break;
        }
    }

    uint8_t ppuRead(uint16_t addr) override {
        uint16_t a = addr & 0x1FFF;
        int bank;
        if (chrMode_ == 0) {
            bank = chrReg_[7] | (chrUpper_ << 8);
            return chr_[(size_t)(bank % chrBanks_) * 0x400 + (a & 0x3FF)];
        }
        if (chrMode_ == 1) {
            bank = (a < 0x1000 ? chrReg_[3] : chrReg_[7]) | (chrUpper_ << 8);
            int banks4 = (int)(chr_.size() / 0x1000);
            if (banks4 < 1) banks4 = 1;
            return chr_[(size_t)((bank % banks4) * 0x1000) + (a & 0x0FFF)];
        }
        if (chrMode_ == 2) {
            int slot = (a >> 11) & 3;
            bank = chrReg_[slot * 2 + 1] | (chrUpper_ << 8);
            int banks2 = (int)(chr_.size() / 0x800);
            if (banks2 < 1) banks2 = 1;
            return chr_[(size_t)((bank % banks2) * 0x800) + (a & 0x7FF)];
        }
        int slot = (a >> 10) & 7;
        bank = chrReg_[slot] | (chrUpper_ << 8);
        return chr_[(size_t)(bank % chrBanks_) * 0x400 + (a & 0x3FF)];
    }
    void ppuWrite(uint16_t addr, uint8_t v) override {
        if (chrRam_) chr_[addr & 0x1FFF] = v;
    }

    void scanline() override {
        if (scanline_ >= 239) scanline_ = 0;
        else scanline_++;
        if (irqEnabled_ && irqCompare_ != 0 && scanline_ == irqCompare_) irqPending_ = true;
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back((uint8_t)prgMode_); b.push_back((uint8_t)chrMode_);
        for (int i = 0; i < 4; i++) b.push_back(prgReg_[i]);
        for (int i = 0; i < 8; i++) b.push_back(chrReg_[i]);
        b.push_back(chrUpper_); b.push_back(ntMap_); b.push_back(fillTile_); b.push_back(fillColor_);
        b.insert(b.end(), exram_, exram_ + 1024);
        b.push_back(mulA_); b.push_back(mulB_); stWr16(b, product_);
        b.push_back(irqCompare_); b.push_back(irqEnabled_); b.push_back(irqPending_);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        prgMode_ = stRd8(p) & 3; chrMode_ = stRd8(p) & 3;
        for (int i = 0; i < 4; i++) prgReg_[i] = stRd8(p);
        for (int i = 0; i < 8; i++) chrReg_[i] = stRd8(p);
        chrUpper_ = stRd8(p); ntMap_ = stRd8(p); fillTile_ = stRd8(p); fillColor_ = stRd8(p);
        memcpy(exram_, p, 1024); p += 1024;
        mulA_ = stRd8(p); mulB_ = stRd8(p); product_ = stRd16(p);
        irqCompare_ = stRd8(p); irqEnabled_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
    }

private:
    void updateMirroring() {
        int a = ntMap_ & 3, b = (ntMap_ >> 2) & 3, c = (ntMap_ >> 4) & 3, d = (ntMap_ >> 6) & 3;
        if (a == 0 && b == 0 && c == 1 && d == 1) mirroring_ = Mirroring::Vertical;
        else if (a == 0 && b == 1 && c == 0 && d == 1) mirroring_ = Mirroring::Horizontal;
        else if (a == 0 && b == 0 && c == 0 && d == 0) mirroring_ = Mirroring::SingleLow;
        else if (a == 1 && b == 1 && c == 1 && d == 1) mirroring_ = Mirroring::SingleHigh;
    }

    int prgBanks_ = 1, chrBanks_ = 1;
    int prgMode_ = 3, chrMode_ = 3;
    uint8_t prgReg_[4] = {0, 1, 2, 0};
    uint8_t chrReg_[8] = {};
    uint8_t chrUpper_ = 0;
    uint8_t ntMap_ = 0, fillTile_ = 0, fillColor_ = 0, exramMode_ = 0;
    uint8_t exram_[1024] = {};
    uint8_t mulA_ = 0, mulB_ = 0;
    uint16_t product_ = 0;
    uint8_t irqCompare_ = 0;
    bool irqEnabled_ = false, irqPending_ = false;
    int scanline_ = 0;
};

// ------------------------------------------------- Mapper 24/26: Konami VRC6
// Akumajou Densetsu (24, VRC6a) / Madara, Esper Dream 2 (26, VRC6b).
// Adds three expansion sound channels (2 pulse + sawtooth) on the cartridge.
class Mapper6502VRC6 : public Mapper {
public:
    Mapper6502VRC6(std::vector<uint8_t> prg, std::vector<uint8_t> chr, Mirroring m,
                   bool battery, bool swapA0A1)
        : Mapper(std::move(prg), std::move(chr), m, battery), swapA0A1_(swapA0A1) {
        prgBanks16_ = (int)(prg_.size() / 0x4000);
        prgBanks8_ = (int)(prg_.size() / 0x2000);
        prgRam_.resize(0x2000, 0);
    }

    uint8_t cpuRead(uint16_t addr) override {
        if (addr >= 0x6000 && addr < 0x8000) return prgRamEnable_ ? prgRam_[addr - 0x6000] : 0;
        if (addr < 0x8000) return 0;
        int bank;
        if (addr < 0xC000)      bank = (prg16_ % (prgBanks16_ ? prgBanks16_ : 1)) * 2 + ((addr >> 13) & 1);
        else if (addr < 0xE000) bank = prg8_;
        else                    bank = prgBanks8_ - 1;
        return prg_[((size_t)(bank % prgBanks8_)) * 0x2000 + (addr & 0x1FFF)];
    }

    void cpuWrite(uint16_t addr, uint8_t v) override {
        if (addr >= 0x6000 && addr < 0x8000) { if (prgRamEnable_) prgRam_[addr - 0x6000] = v; return; }
        if (addr < 0x8000) return;
        // VRC6b swaps the A0/A1 lines feeding the register decoder
        uint16_t reg = addr & 0xF000;
        int idx = addr & 3;
        if (swapA0A1_) idx = ((idx & 1) << 1) | ((idx >> 1) & 1);

        switch (reg) {
        case 0x8000: prg16_ = v & 0x0F; break;
        case 0x9000: case 0xA000: case 0xB000: {
            if (reg == 0xB000 && idx == 3) { writeBankMode(v); break; }
            audioWrite(reg, idx, v);
            break;
        }
        case 0xC000: prg8_ = v & 0x1F; break;
        case 0xD000: chrReg_[idx] = v; break;
        case 0xE000: chrReg_[4 + idx] = v; break;
        case 0xF000:
            if (idx == 0) irqLatch_ = v;
            else if (idx == 1) {
                irqMode_ = v & 4;
                irqEnable_ = v & 2;
                irqEnableAfterAck_ = v & 1;
                if (irqEnable_) { irqCounter_ = irqLatch_; irqPrescaler_ = 341; }
                irqPending_ = false;
            } else if (idx == 2) {
                irqPending_ = false;
                irqEnable_ = irqEnableAfterAck_;
            }
            break;
        }
    }

    uint8_t ppuRead(uint16_t addr) override {
        size_t banks1k = chr_.size() / 0x400;
        if (!banks1k) return 0;
        int slot = (addr >> 10) & 7;
        int bank;
        switch (chrMode_) {
        case 0:  bank = chrReg_[slot]; break;                          // 8 x 1KB
        case 1:  bank = (chrReg_[slot >> 1] << 1) | (slot & 1); break; // 4 x 2KB
        default: bank = (slot < 4) ? chrReg_[slot]                     // 4 x 1KB + 2 x 2KB
                                   : ((chrReg_[4 + ((slot - 4) >> 1)] << 1) | (slot & 1));
                 break;
        }
        return chr_[((size_t)(bank % (int)banks1k)) * 0x400 + (addr & 0x3FF)];
    }

    // ---- VRC IRQ: prescaler counts 341 "PPU-ish" ticks per scanline in mode 0 ----
    void cpuCycle() override {
        clockAudio();
        if (!irqEnable_) return;
        if (irqMode_) {                       // cycle mode
            clockIrqCounter();
        } else {                              // scanline mode
            irqPrescaler_ -= 3;
            if (irqPrescaler_ <= 0) {
                irqPrescaler_ += 341;
                clockIrqCounter();
            }
        }
    }
    bool irqPending() const override { return irqPending_; }
    void irqClear() override { irqPending_ = false; }

    // ---- expansion audio ----
    bool hasExpansionAudio() const override { return true; }
    int expansionChannel(int ch) const override {
        switch (ch) {
        case 0: return expMute_[0] ? 0 : pulseOut(p1_);
        case 1: return expMute_[1] ? 0 : pulseOut(p2_);
        default: return expMute_[2] ? 0 : sawOut();
        }
    }
    float audioOut() const override {
        int sum = expansionChannel(0) + expansionChannel(1) + expansionChannel(2);
        return sum * expansionGain();
    }
    // 6-bit linear DAC, leveled against the 2A03 mix
    float expansionGain() const override { return 0.0065f; }

    void saveState(std::vector<uint8_t>& b) const override {
        Mapper::saveState(b);
        b.push_back(prg16_); b.push_back(prg8_);
        b.insert(b.end(), chrReg_, chrReg_ + 8);
        stWr32(b, (uint32_t)chrMode_); b.push_back(prgRamEnable_);
        b.push_back(irqLatch_); b.push_back(irqCounter_);
        stWr32(b, (uint32_t)irqPrescaler_);
        b.push_back(irqMode_); b.push_back(irqEnable_); b.push_back(irqEnableAfterAck_); b.push_back(irqPending_);
        b.push_back(halt_); stWr32(b, (uint32_t)freqShift_);
        // pulses
        b.push_back(p1_.volume); b.push_back(p1_.duty); b.push_back(p1_.ignoreDuty); b.push_back(p1_.enabled);
        stWr16(b, p1_.freq); stWr32(b, (uint32_t)p1_.timer); stWr32(b, (uint32_t)p1_.step);
        b.push_back(p2_.volume); b.push_back(p2_.duty); b.push_back(p2_.ignoreDuty); b.push_back(p2_.enabled);
        stWr16(b, p2_.freq); stWr32(b, (uint32_t)p2_.timer); stWr32(b, (uint32_t)p2_.step);
        // sawtooth
        b.push_back(saw_.rate); b.push_back(saw_.accumulator); b.push_back(saw_.enabled);
        stWr16(b, saw_.freq); stWr32(b, (uint32_t)saw_.timer); stWr32(b, (uint32_t)saw_.step);
    }
    void loadState(const uint8_t*& p) override {
        Mapper::loadState(p);
        prg16_ = stRd8(p); prg8_ = stRd8(p);
        memcpy(chrReg_, p, 8); p += 8;
        chrMode_ = (int)stRd32(p); prgRamEnable_ = stRd8(p) != 0;
        irqLatch_ = stRd8(p); irqCounter_ = stRd8(p);
        irqPrescaler_ = (int)stRd32(p);
        irqMode_ = stRd8(p) != 0; irqEnable_ = stRd8(p) != 0; irqEnableAfterAck_ = stRd8(p) != 0; irqPending_ = stRd8(p) != 0;
        halt_ = stRd8(p) != 0; freqShift_ = (int)stRd32(p);
        p1_.volume = stRd8(p); p1_.duty = stRd8(p); p1_.ignoreDuty = stRd8(p) != 0; p1_.enabled = stRd8(p) != 0;
        p1_.freq = stRd16(p); p1_.timer = (int)stRd32(p); p1_.step = (int)stRd32(p);
        p2_.volume = stRd8(p); p2_.duty = stRd8(p); p2_.ignoreDuty = stRd8(p) != 0; p2_.enabled = stRd8(p) != 0;
        p2_.freq = stRd16(p); p2_.timer = (int)stRd32(p); p2_.step = (int)stRd32(p);
        saw_.rate = stRd8(p); saw_.accumulator = stRd8(p); saw_.enabled = stRd8(p) != 0;
        saw_.freq = stRd16(p); saw_.timer = (int)stRd32(p); saw_.step = (int)stRd32(p);
    }

private:
    struct Pulse {
        uint8_t volume = 0, duty = 0;
        bool ignoreDuty = false, enabled = false;
        uint16_t freq = 0;
        int timer = 0, step = 15;
    } p1_, p2_;
    struct Saw {
        uint8_t rate = 0, accumulator = 0;
        bool enabled = false;
        uint16_t freq = 0;
        int timer = 0, step = 0;
    } saw_;

    int pulseOut(const Pulse& p) const {
        if (!p.enabled) return 0;
        return (p.ignoreDuty || p.step <= p.duty) ? p.volume : 0;
    }
    int sawOut() const { return saw_.enabled ? (saw_.accumulator >> 3) : 0; }

    void audioWrite(uint16_t reg, int idx, uint8_t v) {
        if (reg == 0x9000 && idx == 3) {        // frequency control
            halt_ = v & 1;
            freqShift_ = (v & 4) ? 8 : ((v & 2) ? 4 : 0);
            return;
        }
        if (reg == 0xB000) {                    // sawtooth
            if (idx == 0) saw_.rate = v & 0x3F;
            else if (idx == 1) saw_.freq = (saw_.freq & 0xF00) | v;
            else {
                saw_.freq = (saw_.freq & 0x0FF) | ((v & 0x0F) << 8);
                saw_.enabled = v & 0x80;
                if (!saw_.enabled) { saw_.accumulator = 0; saw_.step = 0; }
            }
            return;
        }
        Pulse& p = (reg == 0x9000) ? p1_ : p2_;
        if (idx == 0) {
            p.volume = v & 0x0F;
            p.duty = (v >> 4) & 7;
            p.ignoreDuty = v & 0x80;
        } else if (idx == 1) {
            p.freq = (p.freq & 0xF00) | v;
        } else {
            p.freq = (p.freq & 0x0FF) | ((v & 0x0F) << 8);
            p.enabled = v & 0x80;
            if (!p.enabled) p.step = 15;
        }
    }

    void clockPulse(Pulse& p) {
        if (!p.enabled) return;
        if (--p.timer <= 0) {
            p.timer = (p.freq >> freqShift_) + 1;
            p.step = (p.step - 1) & 0x0F;
        }
    }
    void clockAudio() {
        if (halt_) return;
        clockPulse(p1_);
        clockPulse(p2_);
        if (saw_.enabled && --saw_.timer <= 0) {
            saw_.timer = (saw_.freq >> freqShift_) + 1;
            saw_.step++;
            if (saw_.step & 1) saw_.accumulator += saw_.rate;
            if (saw_.step >= 14) { saw_.step = 0; saw_.accumulator = 0; }
        }
    }

    void clockIrqCounter() {
        if (irqCounter_ == 0xFF) { irqCounter_ = irqLatch_; irqPending_ = true; }
        else irqCounter_++;
    }

    void writeBankMode(uint8_t v) {
        chrMode_ = v & 3;
        prgRamEnable_ = v & 0x80;
        if (chrMode_ == 0) {           // CIRAM nametables, mirroring from bits 2-3
            switch ((v >> 2) & 3) {
            case 0: mirroring_ = Mirroring::Vertical; break;
            case 1: mirroring_ = Mirroring::Horizontal; break;
            case 2: mirroring_ = Mirroring::SingleLow; break;
            default: mirroring_ = Mirroring::SingleHigh; break;
            }
        }
    }

    bool swapA0A1_;
    int prgBanks16_ = 1, prgBanks8_ = 1;
    uint8_t prg16_ = 0, prg8_ = 0;
    uint8_t chrReg_[8] = {};
    int chrMode_ = 0;
    bool prgRamEnable_ = true;
    // IRQ
    uint8_t irqLatch_ = 0, irqCounter_ = 0;
    int irqPrescaler_ = 341;
    bool irqMode_ = false, irqEnable_ = false, irqEnableAfterAck_ = false, irqPending_ = false;
    // audio globals
    bool halt_ = false;
    int freqShift_ = 0;
};

// ---------------------------------------------------------------- ROM loader
std::unique_ptr<Mapper> loadRom(const uint8_t* data, size_t size) {
    if (size < 16 || memcmp(data, "NES\x1A", 4) != 0) return nullptr;

    int prgBanks = data[4];
    int chrBanks = data[5];
    uint8_t flags6 = data[6];
    uint8_t flags7 = data[7];
    // Archaic iNES: the classic dirty header writes "DiskDude!" over bytes
    // 7-15, which makes flags7's upper nibble unreliable. Do not treat every
    // nonzero byte 12-15 as garbage: valid headers (e.g. mapper 71/148) can
    // have a 0x01 there, and ignoring flags7 would select the wrong mapper.
    bool dirtyHeader = memcmp(data + 7, "DiskDude!", 9) == 0;
    int mapperNum = (flags6 >> 4) | (dirtyHeader ? 0 : (flags7 & 0xF0));
    bool battery = flags6 & 0x02;
    bool trainer = flags6 & 0x04;

    Mirroring mirror;
    if (flags6 & 0x08) mirror = Mirroring::FourScreen;
    else mirror = (flags6 & 0x01) ? Mirroring::Vertical : Mirroring::Horizontal;

    size_t offset = 16 + (trainer ? 512 : 0);
    size_t prgSize = (size_t)prgBanks * 0x4000;
    size_t chrSize = (size_t)chrBanks * 0x2000;
    if (offset + prgSize + chrSize > size) return nullptr;

    std::vector<uint8_t> prg(data + offset, data + offset + prgSize);
    std::vector<uint8_t> chr(data + offset + prgSize, data + offset + prgSize + chrSize);

    switch (mapperNum) {
    case 0: return std::make_unique<Mapper0>(std::move(prg), std::move(chr), mirror, battery);
    case 1: return std::make_unique<Mapper1>(std::move(prg), std::move(chr), mirror, battery);
    case 2: return std::make_unique<Mapper2>(std::move(prg), std::move(chr), mirror, battery);
    case 3: return std::make_unique<Mapper3>(std::move(prg), std::move(chr), mirror, battery);
    case 4: return std::make_unique<Mapper4>(std::move(prg), std::move(chr), mirror, battery);
    case 5: return std::make_unique<Mapper5>(std::move(prg), std::move(chr), mirror, battery);
    case 7: return std::make_unique<Mapper7>(std::move(prg), std::move(chr), mirror, battery);
    case 9: return std::make_unique<Mapper9>(std::move(prg), std::move(chr), mirror, battery);
    case 18: return std::make_unique<Mapper18>(std::move(prg), std::move(chr), mirror, battery);
    case 19: return std::make_unique<Mapper19>(std::move(prg), std::move(chr), mirror, battery);
    case 23: return std::make_unique<MapperVRC>(std::move(prg), std::move(chr), mirror, battery, 23);
    case 24: return std::make_unique<Mapper6502VRC6>(std::move(prg), std::move(chr), mirror, battery, false);
    case 25: return std::make_unique<MapperVRC>(std::move(prg), std::move(chr), mirror, battery, 25);
    case 26: return std::make_unique<Mapper6502VRC6>(std::move(prg), std::move(chr), mirror, battery, true);
    case 32: return std::make_unique<Mapper32>(std::move(prg), std::move(chr), mirror, battery);
    case 48: return std::make_unique<Mapper48>(std::move(prg), std::move(chr), mirror, battery);
    case 69: return std::make_unique<Mapper69>(std::move(prg), std::move(chr), mirror, battery);
    case 71: return std::make_unique<Mapper71>(std::move(prg), std::move(chr), mirror, battery);
    case 148: return std::make_unique<Mapper148>(std::move(prg), std::move(chr), mirror, battery);
    default: return nullptr;
    }
}

} // namespace nes
