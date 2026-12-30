/**
 * Payloads 100% sintéticos gerados a partir das fixtures fictícias de holerite
 * (tests/fixtures/payslips.ts). Não contêm dados reais, PII, nome, matrícula,
 * CNPJ, conta ou número completo de contrato.
 */
export const PAYSLIP_PAYLOADS = {
  "jul2030": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 4200,
        "advance": 2100,
        "inss": 462.3,
        "irrf": 175.4,
        "payrollLoans": 420,
        "netRealIncome": 3400.4,
        "referenceMonth": "2030-07",
        "referenceLabel": "07/2030",
        "payDate": "2030-07-30",
        "kind": "MONTHLY",
        "isProvisional": false,
        "grossTotal": 5040,
        "deductionsTotal": 3739.6,
        "netTotal": 1300.4,
        "fgtsMonth": 403.2,
        "fgts13": null,
        "fgtsBase": 5040,
        "fgts13Base": null,
        "inssBase": 5040,
        "irBase": 5040,
        "inssTotal": 462.3,
        "irrfTotal": 175.4,
        "consignadoTotal": 420,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 4200,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 840,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 420,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "2821",
            "description": "Adiant Quinzenal",
            "amount": 2100,
            "quantity": null,
            "kind": "TRANSFER"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Plano Sintético",
            "amount": 135.5,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 175.4,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 462.3,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5610",
            "description": "Vale Refeitório",
            "amount": 247.8,
            "quantity": 22,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 198.6,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "999",
            "contractRef": "c618d095f1b64ecdb",
            "totalAmount": 3000,
            "discountedAmount": 190,
            "outstandingReported": 1234.56
          },
          {
            "bank": "999",
            "contractRef": "c628d0af2a150b746",
            "totalAmount": 1800,
            "discountedAmount": 230,
            "outstandingReported": 2345.67
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2030-07-30",
        "description": "0010 Salário Base",
        "amount": 4200,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 840,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "0240 Desconto eConsignado",
        "amount": 420,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "2821 Adiant Quinzenal",
        "amount": 2100,
        "type": "TRANSFER",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "3323 Assist Médica - Plano Sintético",
        "amount": 135.5,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "5500 IR Retido",
        "amount": 175.4,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "5560 INSS",
        "amount": 462.3,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "5610 Vale Refeitório",
        "amount": 247.8,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-07-30",
        "description": "5616 Vale Alimentação",
        "amount": 198.6,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  },
  "nov2030": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 4200,
        "advance": 2100,
        "inss": 461.2,
        "irrf": 180.6,
        "payrollLoans": 330,
        "netRealIncome": 3427.9,
        "referenceMonth": "2030-11",
        "referenceLabel": "11/2030",
        "payDate": "2030-11-30",
        "kind": "MONTHLY",
        "isProvisional": false,
        "grossTotal": 5040,
        "deductionsTotal": 3712.1,
        "netTotal": 1327.9,
        "fgtsMonth": 403.2,
        "fgts13": 252,
        "fgtsBase": 5040,
        "fgts13Base": 3150,
        "inssBase": 5040,
        "irBase": 5040,
        "inssTotal": 461.2,
        "irrfTotal": 180.6,
        "consignadoTotal": 330,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 4200,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 840,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 330,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "2821",
            "description": "Adiant Quinzenal",
            "amount": 2100,
            "quantity": null,
            "kind": "TRANSFER"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Plano Sintético",
            "amount": 135.5,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "3540",
            "description": "Co-Participação Plano Sintético",
            "amount": 58.4,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 180.6,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 461.2,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5610",
            "description": "Vale Refeitório",
            "amount": 247.8,
            "quantity": 22,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 198.6,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "777",
            "contractRef": "c638d0c85273c81b1",
            "totalAmount": 3960,
            "discountedAmount": 330,
            "outstandingReported": 4089
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2030-11-30",
        "description": "0010 Salário Base",
        "amount": 4200,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 840,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "0240 Desconto eConsignado",
        "amount": 330,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "2821 Adiant Quinzenal",
        "amount": 2100,
        "type": "TRANSFER",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "3323 Assist Médica - Plano Sintético",
        "amount": 135.5,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "3540 Co-Participação Plano Sintético",
        "amount": 58.4,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "5500 IR Retido",
        "amount": 180.6,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "5560 INSS",
        "amount": 461.2,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "5610 Vale Refeitório",
        "amount": 247.8,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-11-30",
        "description": "5616 Vale Alimentação",
        "amount": 198.6,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  },
  "dez2030Provisional": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 4200,
        "advance": null,
        "inss": 461.2,
        "irrf": 180.6,
        "payrollLoans": 330,
        "netRealIncome": 3734.1,
        "referenceMonth": "2030-12",
        "referenceLabel": "12/2030",
        "payDate": "2030-12-30",
        "kind": "MONTHLY",
        "isProvisional": true,
        "grossTotal": 5040,
        "deductionsTotal": 1305.9,
        "netTotal": 3734.1,
        "fgtsMonth": 403.2,
        "fgts13": null,
        "fgtsBase": 5040,
        "fgts13Base": null,
        "inssBase": 5040,
        "irBase": 5040,
        "inssTotal": 461.2,
        "irrfTotal": 180.6,
        "consignadoTotal": 330,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 4200,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 840,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 330,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Plano Sintético",
            "amount": 135.5,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 180.6,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 461.2,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 198.6,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "777",
            "contractRef": "c638d0c85273c81b1",
            "totalAmount": 3960,
            "discountedAmount": 330,
            "outstandingReported": 4089
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2030-12-30",
        "description": "0010 Salário Base",
        "amount": 4200,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 840,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "0240 Desconto eConsignado",
        "amount": 330,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "3323 Assist Médica - Plano Sintético",
        "amount": 135.5,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "5500 IR Retido",
        "amount": 180.6,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "5560 INSS",
        "amount": 461.2,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "5616 Vale Alimentação",
        "amount": 198.6,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  },
  "dez2030Definitive": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 4200,
        "advance": 2100,
        "inss": 463.1,
        "irrf": 182.7,
        "payrollLoans": 330,
        "netRealIncome": 3671.7,
        "referenceMonth": "2030-12",
        "referenceLabel": "12/2030",
        "payDate": "2030-12-30",
        "kind": "MONTHLY",
        "isProvisional": false,
        "grossTotal": 5040,
        "deductionsTotal": 3468.3,
        "netTotal": 1571.7,
        "fgtsMonth": 403.2,
        "fgts13": null,
        "fgtsBase": 5040,
        "fgts13Base": null,
        "inssBase": 5040,
        "irBase": 5040,
        "inssTotal": 463.1,
        "irrfTotal": 182.7,
        "consignadoTotal": 330,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 4200,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 840,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 330,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "2821",
            "description": "Adiant Quinzenal",
            "amount": 2100,
            "quantity": null,
            "kind": "TRANSFER"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Plano Sintético",
            "amount": 135.5,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "3540",
            "description": "Co-Participação Plano Sintético",
            "amount": 58.4,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 182.7,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 463.1,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 198.6,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "777",
            "contractRef": "c638d0c85273c81b1",
            "totalAmount": 3960,
            "discountedAmount": 330,
            "outstandingReported": 4089
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2030-12-30",
        "description": "0010 Salário Base",
        "amount": 4200,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 840,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "0240 Desconto eConsignado",
        "amount": 330,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "2821 Adiant Quinzenal",
        "amount": 2100,
        "type": "TRANSFER",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "3323 Assist Médica - Plano Sintético",
        "amount": 135.5,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "3540 Co-Participação Plano Sintético",
        "amount": 58.4,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "5500 IR Retido",
        "amount": 182.7,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "5560 INSS",
        "amount": 463.1,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2030-12-30",
        "description": "5616 Vale Alimentação",
        "amount": 198.6,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  }
} as const;
